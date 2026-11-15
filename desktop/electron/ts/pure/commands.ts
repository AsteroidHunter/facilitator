// one command file of the test channel (root S17, E17): what the hook asks the app
// to do. only while FACILITATOR_APP_PROFILE is set does the channel exist at all.
// full-screen, find and window are this build's own, no shared hook verbs:
// full-screen puts a window that was opened the way Finder opens it, with no driver
// attached, in or out of native full screen (refused in a background run); find
// opens Edit > Find with words in it and answers the count; window answers the
// window's id for a picture of that window alone (screencapture -l), its bounds and
// whether the app or the window ever took the focus, after an op when one is named:
// minimize, restore, hide or show (shown without activating the app). the driver
// cannot read a page's visibility: once attached it emulates a focused page, which
// chromium keeps counted as shown, so visibility is read through this channel.
// terminal drives the terminal panel as a person would (terminal-panel.js), its green
// button too (expand, on), holds a frame of its opening slide for a picture (hold,
// ms), and answers its facts: the panel, its shells and the page's tabs. leave queues the
// answer, leave or stay, for the page's next "Leave site?" (leave-question.js), and
// answers the questions asked so far. quit-question queues quit or cancel, with
// dontAsk, for the next "Quit Facilitator?" asked while agents listen
const path: typeof import("node:path") = require("node:path");

const VERBS = new Set(["probe", "close-window", "reopen", "reload", "quit-menu", "capture", "full-screen", "find",
                       "window", "terminal", "leave", "quit-question", "tray", "login", "setup", "settings-signin"]);
// the menu bar item's items a test may click (pure/tray-menu.js)
const TRAY_ITEMS = new Set(["tray-open", "tray-login", "tray-quit"]);
const WINDOW_OPS = new Set(["minimize", "restore", "hide", "show", "size"]);
const TERMINAL_OPS = new Set(["state", "open", "hide", "command", "type", "lines", "answer", "height", "jobs", "expand",
                              "hold"]);
const TERMINAL_COMMANDS = new Set(["toggle", "new-tab", "close-tab", "clear", "select-all", "next-tab",
  "previous-tab", "font-bigger", "font-smaller", "font-reset", "select-1", "select-2", "select-3", "select-4",
  "select-5", "select-6", "select-7", "select-8", "select-9"]);
// setup drives the first-open box as a person would: state answers its facts (running, the
// button's words, where the sign-in stands), type sends keys to the installer, lines reads the
// box back, again presses its button; and the sign-in box beside it: signin-type sends keys to
// the sign-in program, signin-lines reads that box back, signin-press presses its button,
// signin-yes and signin-no answer the question whether to continue without its agent, and
// places answers where both boxes are
const SETUP_OPS = new Set(["state", "type", "lines", "again", "signin-type", "signin-lines", "signin-press", "signin-yes",
                           "signin-no", "places"]);
// settings-signin drives the sign-in in an agent's row in Settings as a person would: state answers where
// it stands, begin presses Sign in on the row of an agent (text is claude or codex), type sends keys to the
// sign-in program, lines reads the box in the row back, press presses the box's button, and stop presses
// the x
const SETTINGS_SIGNIN_OPS = new Set(["state", "begin", "type", "lines", "press", "stop"]);
const TYPE_MAX = 4096;
const whole = (n: number, least: number, most: number) => Number.isInteger(n) && n >= least && n <= most;

function parseTerminal(c: UncheckedJson): TerminalCommand | { error: string } {
  if (!TERMINAL_OPS.has(c.op)) return { error: "terminal's op is " + [...TERMINAL_OPS].join(", ") };
  const out: TerminalCommand = { verb: "terminal", op: c.op };
  if (c.op === "command") {
    if (!TERMINAL_COMMANDS.has(c.name)) return { error: "terminal command needs a known name" };
    out.name = c.name;
  } else if (c.op === "type") {
    if (typeof c.text !== "string" || !c.text || c.text.length > TYPE_MAX) return { error: "terminal type needs text" };
    out.text = c.text;
  } else if (c.op === "lines") {
    if (c.id !== undefined && !whole(c.id, 1, 1e9)) return { error: "terminal lines' id is a shell's" };
    if (c.count !== undefined && !whole(c.count, 1, 10000)) return { error: "terminal lines' count is 1 to 10000" };
    if (c.id !== undefined) out.id = c.id;
    if (c.count !== undefined) out.count = c.count;
  } else if (c.op === "answer") {
    if (c.answer !== "terminate" && c.answer !== "cancel") return { error: "terminal answer is terminate or cancel" };
    out.answer = c.answer;
  } else if (c.op === "height") {
    if (!whole(c.height, 1, 10000)) return { error: "terminal height needs points" };
    out.height = c.height;
  } else if (c.op === "expand") {
    if (typeof c.on !== "boolean") return { error: "terminal expand needs on: true or false" };
    out.on = c.on;
  } else if (c.op === "hold") {
    if (typeof c.ms !== "number" || !(c.ms >= 0 && c.ms <= 300)) return { error: "terminal hold needs ms, 0 to 300" };
    out.ms = c.ms;
  }
  return out;
}

function parseSetup(c: UncheckedJson): ChannelCommand {
  if (c.op === undefined) return { verb: "setup", op: "state" };
  if (!SETUP_OPS.has(c.op)) return { error: "setup's op is " + [...SETUP_OPS].join(", ") };
  if (c.op === "type" || c.op === "signin-type") {
    if (typeof c.text !== "string" || !c.text || c.text.length > TYPE_MAX) return { error: `setup ${c.op} needs text` };
    return { verb: "setup", op: c.op, text: c.text };
  }
  return { verb: "setup", op: c.op };
}

function parseSettingsSignIn(c: UncheckedJson): ChannelCommand {
  if (c.op === undefined) return { verb: "settings-signin", op: "state" };
  if (!SETTINGS_SIGNIN_OPS.has(c.op)) return { error: "settings-signin's op is " + [...SETTINGS_SIGNIN_OPS].join(", ") };
  if (c.op === "type") {
    if (typeof c.text !== "string" || !c.text || c.text.length > TYPE_MAX) return { error: "settings-signin type needs text" };
    return { verb: "settings-signin", op: "type", text: c.text };
  }
  if (c.op === "begin") {
    if (c.text !== "claude" && c.text !== "codex") return { error: "settings-signin begin needs text: claude or codex" };
    return { verb: "settings-signin", op: "begin", text: c.text };
  }
  return { verb: "settings-signin", op: c.op };
}

function parseCommand(text: string): ChannelCommand {
  let c: UncheckedJson;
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
    // which page: the one on top (the default), the find field's own, the terminal's,
    // or the window's (the board's with the terminal laid over it)
    if (c.view !== undefined && !["find", "terminal", "window", "setup"].includes(c.view))
      return { error: "capture's view is find, terminal, window, setup or none" };
    return c.view ? { verb: "capture", path: c.path, view: c.view } : { verb: "capture", path: c.path };
  }
  if (c.do === "full-screen") {
    if (typeof c.on !== "boolean") return { error: "full-screen needs on: true or false" };
    return { verb: "full-screen", on: c.on };
  }
  if (c.do === "find") {
    if (typeof c.text !== "string" || !c.text) return { error: "find needs words" };
    return { verb: "find", text: c.text };
  }
  if (c.do === "window") {
    if (c.op === undefined) return { verb: "window" };
    if (!WINDOW_OPS.has(c.op)) return { error: "window's op is minimize, restore, hide, show or size" };
    if (c.op === "size") {
      if (!whole(c.width, 1, 20000) || !whole(c.height, 1, 20000)) return { error: "window size needs a width and height" };
      return { verb: "window", op: "size", width: c.width, height: c.height };
    }
    return { verb: "window", op: c.op };
  }
  if (c.do === "terminal") return parseTerminal(c);
  if (c.do === "setup") return parseSetup(c);
  if (c.do === "settings-signin") return parseSettingsSignIn(c);
  if (c.do === "leave") {
    if (c.answer === undefined) return { verb: "leave" };
    if (c.answer !== "leave" && c.answer !== "stay") return { error: "leave's answer is leave or stay" };
    return { verb: "leave", answer: c.answer };
  }
  if (c.do === "tray") {
    if (c.click === undefined) return { verb: "tray" };
    if (!TRAY_ITEMS.has(c.click)) return { error: "tray's click is " + [...TRAY_ITEMS].join(", ") };
    return { verb: "tray", click: c.click };
  }
  if (c.do === "quit-question") {
    if (c.answer === undefined) return { verb: "quit-question" };
    if (c.answer !== "quit" && c.answer !== "cancel") return { error: "quit-question's answer is quit or cancel" };
    if (c.dontAsk !== undefined && typeof c.dontAsk !== "boolean") return { error: "quit-question's dontAsk is true or false" };
    return { verb: "quit-question", answer: c.answer, dontAsk: c.dontAsk === true };
  }
  return { verb: c.do };
}

module.exports = { parseCommand, VERBS, WINDOW_OPS, TERMINAL_OPS, TERMINAL_COMMANDS } satisfies Api;
export type Api = { parseCommand: typeof parseCommand; VERBS: typeof VERBS; WINDOW_OPS: typeof WINDOW_OPS; TERMINAL_OPS: typeof TERMINAL_OPS; TERMINAL_COMMANDS: typeof TERMINAL_COMMANDS };
