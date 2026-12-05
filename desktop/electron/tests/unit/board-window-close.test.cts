// the board window's red button (ts/board-window.ts), with no window on any screen: a
// stand-in electron and a stand-in window that works as electron's does where it
// matters here. a close hides the window and keeps the page; from full screen it goes
// see-through, leaves full screen, and then waits, looking each frame, until macOS has
// finished its exit and put the window back (the window reads as shown again); only
// then it hides, once. a press during the exit or the wait does nothing more, a dock
// click during either wins, the 2 second backstop never hides (only leave-full-screen
// and then the window reading as shown say the exit is over), and a question asked
// during the exit puts the window up first. a hide before macOS has put the window
// back (in the middle of an exit, or while full screen) is the one thing the stand-in
// marks as a dead full-screen image, and no case may end with one
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");

const WORK_AREA = { x: 0, y: 25, width: 1512, height: 945 };
const FRAME = 16;   // the code looks at the window once a frame after leave-full-screen
const BACK_WITHOUT_SHOW = 300;   // with no show event, the window counts as back this long after leave-full-screen

// electron's window as the close logic meets it. setFullScreen(false) starts an exit that
// finishExit() ends, as macOS ends it, with leave-full-screen emitted at once inside; the
// real window is off the screen (isVisible() reads false) while macOS shows its picture of
// it, and putBack() is macOS's last step, which comes after that event and puts the real
// window back, with the window's show event (electron's, from macOS reporting the window
// drawn again), or without it for a window that ends the exit covered; a hide before it is
// the dead picture. a change asked for during an exit is queued, as
// NativeWindowMac::SetFullScreen does (electron 44.11.6); maskClearsAtStart makes
// isFullScreen() read false from the start of the exit, the other way the style mask could
// behave; visibleThroughExit makes isVisible() read true all through the exit, as it did on
// a real Mac (electron's isVisible() leaves the occlusion out)
class FakeWindow extends EventEmitter {
  static last: FakeWindow | null = null;
  calls: string[] = [];
  fullScreen = false;
  exiting = false;
  takenOff = false;
  queuedEnter = false;
  maskClearsAtStart = false;
  visibleThroughExit = false;
  opacity = 1;
  shown = true;
  destroyedAlready = false;
  deadImage = false;
  webContents = Object.assign(new EventEmitter(), {
    getURL: () => "about:blank", send: () => {}, getZoomFactor: () => 1,
    navigationHistory: { clear: () => {} }, mainFrame: { executeJavaScript: async () => null },
  });
  options: unknown;
  constructor(options: unknown) {
    super();
    this.options = options;
    FakeWindow.last = this;
  }
  loadURL() { return Promise.resolve(); }
  isDestroyed() { return this.destroyedAlready; }
  isFullScreen() { return this.fullScreen; }
  isMinimized() { return false; }
  isVisible() { return this.shown && (!this.takenOff || this.visibleThroughExit); }
  getOpacity() { return this.opacity; }
  isFocused() { return true; }
  restore() {}
  getSize() { return [1200, 900]; }
  getContentSize() { return [1200, 872]; }
  getBounds() { return { x: 100, y: 100, width: 1200, height: 900 }; }
  getNormalBounds() { return { x: 100, y: 100, width: 1200, height: 900 }; }
  setMinimumSize() {}
  setContentSize() {}
  setBounds() {}
  setOpacity(value: number) {
    this.calls.push("setOpacity " + value);
    this.opacity = value;
  }
  setFullScreen(on: boolean) {
    this.calls.push("setFullScreen " + on);
    if (this.exiting) {
      if (on) this.queuedEnter = true;
      return;
    }
    if (on === this.fullScreen) return;
    if (!on) {
      this.exiting = true;
      this.takenOff = true;
      if (this.maskClearsAtStart) this.fullScreen = false;
    } else {
      this.fullScreen = true;
      this.emit("enter-full-screen");
    }
  }
  show() { this.calls.push("show"); this.shown = true; }
  showInactive() { this.calls.push("showInactive"); this.shown = true; }
  hide() {
    this.calls.push("hide");
    if (this.exiting || this.fullScreen || this.takenOff) this.deadImage = true;
    this.shown = false;
  }
  // macOS's last step: the real window is put back and its picture of it is removed; the
  // show event follows unless the window ends the exit covered by another
  putBack(show = true) {
    this.takenOff = false;
    if (show && this.shown) this.emit("show");
  }
  // the green button: macOS starts its own exit, which clears the full-screen bit at once
  // (as on a real Mac, 50 ms in) and takes the real window off the screen
  personExit() {
    this.exiting = true;
    this.takenOff = true;
    this.fullScreen = false;
  }
  // macOS ends the exit: the window is out of full screen and the event is told, from
  // inside the step that goes on to put the window back (putBack())
  finishExit() {
    this.exiting = false;
    this.fullScreen = false;
    this.emit("leave-full-screen");
    if (this.queuedEnter) {
      this.queuedEnter = false;
      this.fullScreen = true;
      this.emit("enter-full-screen");
    }
  }
  // the person's red button: a close event the code may prevent
  press() {
    let prevented = false;
    this.emit("close", { preventDefault: () => { prevented = true; } });
    return prevented;
  }
}

const screenStandIn = Object.assign(new EventEmitter().setMaxListeners(0), {
  getAllDisplays: () => [{ workArea: WORK_AREA }],
  getDisplayNearestPoint: () => ({ workArea: WORK_AREA }),
  getDisplayMatching: () => ({ workArea: WORK_AREA }),
  getCursorScreenPoint: () => ({ x: 0, y: 0 }),
});
// the page's "Leave site?" sheet: what the window was like when it was hung on it
const sheets: { shown: boolean; opacity: number }[] = [];
const dialogStandIn = {
  showMessageBoxSync: (win: FakeWindow) => { sheets.push({ shown: win.shown, opacity: win.opacity }); return 1; },
};
const ELECTRON = require.resolve("electron");
require.cache[ELECTRON] = { id: ELECTRON, filename: ELECTRON, loaded: true,
                            exports: { BrowserWindow: FakeWindow, screen: screenStandIn, dialog: dialogStandIn } } as NodeJS.Module;
const { BoardWindow }: import("../../ts/board-window").Api = require("../../src/board-window");
const { LeaveQuestion }: import("../../ts/leave-question").Api = require("../../src/leave-question");

const folders: string[] = [];
after(() => { for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true }); });

// a board window made as the app makes it, over a stand-in window, its lines and its
// reopen count kept; the saved-place file is in the run's own temporary folder
function made(extra: Partial<BoardWindowOptions> = {}) {
  const lines: LogLine[] = [];
  const state = { reopened: 0, fullScreenChanges: [] as boolean[] };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "board-window-close-"));
  folders.push(folder);
  const board = new BoardWindow({
    stateFile: path.join(folder, "window-state.json"), title: "Facilitator", origin: () => null,
    log: line => lines.push(line), onFullScreenChange: entered => state.fullScreenChanges.push(entered),
    onReopen: () => { state.reopened++; }, ...extra,
  });
  board.create();
  const win = FakeWindow.last!;
  const events = () => lines.filter(l => l.kind === "window").map(l => String(l.event));
  const errors = () => lines.filter(l => l.level === "error");
  return { board, win, lines, state, events, errors, folder };
}

function inFullScreen(extra: Partial<BoardWindowOptions> = {}) {
  const m = made(extra);
  m.win.fullScreen = true;
  return m;
}

test("a plain close, outside full screen, hides at once and touches nothing else", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events } = made();
  assert.equal(win.press(), true, "the close is prevented: the window is hidden, not closed");
  assert.deepEqual(win.calls, ["hide"], "no opacity change, no full screen change, nothing waited for");
  assert.equal(win.shown, false);
  assert.equal(win.opacity, 1);
  assert.deepEqual(events(), ["hidden"]);
  assert.equal(board.hiddenByClose, true);
  assert.equal(board.reenterFullScreen, false);
  assert.equal(board.leaving, false);
  t.mock.timers.tick(5000);
  assert.deepEqual(win.calls, ["hide"], "no timer is left to do more");
  // the dock's click then shows it, in a plain window, and counts a reopen once
  assert.equal(board.needsReopen(), true);
  board.reopen("activate");
  assert.equal(win.shown, true);
  assert.equal(win.opacity, 1);
  assert.equal(board.hiddenByClose, false);
  assert.deepEqual(events(), ["hidden", "reopened"]);
  assert.deepEqual(win.calls.filter(c => c.startsWith("setFullScreen")), [], "a plain window is never sent to full screen");
});

test("a close in full screen goes see-through, leaves full screen, and hides only once macOS has put the window back", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events, errors } = inFullScreen();
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false"], "see-through first, then the exit starts");
  assert.equal(win.opacity, 0);
  assert.equal(board.leaving, true);
  assert.equal(board.reenterFullScreen, true);
  assert.deepEqual(events(), ["closed-from-full-screen"]);
  t.mock.timers.tick(1000);
  assert.equal(win.calls.includes("hide"), false, "nothing is hidden while the exit runs");
  win.finishExit();
  assert.equal(win.calls.includes("hide"), false, "nor inside leave-full-screen itself");
  t.mock.timers.tick(0);
  assert.equal(win.calls.includes("hide"), false, "nor one turn later: the window is not back yet");
  t.mock.timers.tick(FRAME * 3);
  assert.equal(win.calls.includes("hide"), false, "nor on the frames after, while the window reads as not shown");
  assert.equal(win.isVisible(), false);
  assert.equal(board.leaving, true, "still waiting: a press still does nothing");
  win.putBack();
  assert.equal(win.calls.includes("hide"), false, "macOS's step itself does not hide it either");
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false", "hide", "setOpacity 1"],
                   "hidden at the first frame the window reads as shown again, then the opacity is back");
  assert.equal(win.opacity, 1);
  assert.equal(win.shown, false);
  assert.equal(win.deadImage, false);
  assert.equal(board.leaving, false);
  assert.equal(board.hiddenByClose, true);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.deepEqual(errors(), []);
  t.mock.timers.tick(10000);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], "the backstop never hid it again");
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
});

test("the saved place still says full screen while the close is under way, and a reopen goes back to it", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, state, events, folder } = inFullScreen();
  win.press();
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(FRAME);
  board.saveNow();
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "window-state.json"), "utf8")).fullScreen, true,
               "the reopen's full screen is what is saved");
  assert.equal(board.needsReopen(), true);
  win.calls.length = 0;
  board.reopen("activate");
  assert.equal(win.opacity, 1);
  assert.deepEqual(win.calls, ["setOpacity 1", "show", "setFullScreen true"]);
  assert.equal(win.fullScreen, true, "back in full screen");
  assert.equal(state.reopened, 1);
  assert.equal(events().pop(), "reopened");
});

test("a second press during the exit does nothing more, whether the window still reads full screen or not", t => {
  for (const early of [false, true]) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { board, win, events, errors } = inFullScreen();
    win.maskClearsAtStart = early;
    assert.equal(win.press(), true);
    const after = win.calls.slice();
    assert.equal(win.press(), true, "the close is still prevented");
    assert.equal(win.press(), true);
    assert.deepEqual(win.calls, after, `early=${early}: no second exit, no hide, no opacity change`);
    assert.equal(win.deadImage, false, `early=${early}: nothing hid the window in the middle of the exit`);
    assert.equal(board.leaving, true);
    assert.deepEqual(events(), ["closed-from-full-screen"], "no second closed-from-full-screen line");
    win.finishExit();
    win.putBack();
    t.mock.timers.tick(FRAME);
    assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], `early=${early}: hidden exactly once`);
    assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
    assert.deepEqual(errors(), []);
    assert.equal(win.deadImage, false);
    assert.equal(win.opacity, 1);
    t.mock.timers.reset();
  }
});

test("a press between leave-full-screen and the hide (a Command + W electron held for the exit) does nothing more", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { win, events } = inFullScreen();
  win.press();
  win.finishExit();
  assert.equal(win.press(), true, "electron answers a held close right after leave-full-screen");
  assert.equal(win.deadImage, false);
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"]);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.equal(win.deadImage, false);
});

test("macOS has finished early, the window already back when the event comes: hidden at the first frame, never inside the event", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events, errors } = inFullScreen();
  win.press();
  win.finishExit();
  win.putBack();
  assert.equal(win.isVisible(), true, "the window reads as shown again");
  assert.equal(win.calls.includes("hide"), false, "nothing is hidden inside the event");
  t.mock.timers.tick(0);
  assert.equal(win.calls.includes("hide"), false, "nor one turn later: the first look is a frame after the event");
  t.mock.timers.tick(FRAME - 1);
  assert.equal(win.calls.includes("hide"), false);
  t.mock.timers.tick(1);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false", "hide", "setOpacity 1"]);
  assert.equal(win.deadImage, false);
  assert.equal(board.leaving, false);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.deepEqual(errors(), []);
  t.mock.timers.tick(10000);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], "hidden once, and the backstop is gone");
});

test("macOS finishes late: the window waits, frame after frame, and is hidden at the frame after the window is back, within the 2 seconds", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const putBackAt of [100, 600, 1900]) {
    const { board, win, events, errors } = inFullScreen();
    win.press();
    t.mock.timers.tick(50);
    win.finishExit();
    t.mock.timers.tick(putBackAt - 50);
    assert.equal(win.calls.includes("hide"), false, `put back at ${putBackAt}: nothing hidden while the window reads as not shown`);
    assert.equal(win.opacity, 0, "still see-through");
    assert.equal(board.leaving, true);
    win.putBack();
    t.mock.timers.tick(FRAME);
    assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], `put back at ${putBackAt}: hidden at the next frame`);
    assert.equal(win.deadImage, false);
    assert.equal(win.opacity, 1);
    assert.equal(win.shown, false);
    assert.equal(board.leaving, false);
    assert.equal(board.hiddenByClose, true);
    assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
    assert.deepEqual(errors(), []);
    t.mock.timers.tick(10000);
    assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], "the backstop is gone");
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setTimeout"] });
  }
});

// what the real-window run showed (window-close.test.cts W1): isVisible() read true at
// leave-full-screen and all through macOS's exit, and the window's show event came 20 to
// 45 ms after the event; the fix before this hid at the first frame, before the show
test("on a real Mac isVisible() reads true all through the exit: nothing is hidden on the frames after leave-full-screen, only at the frame after the window's show event", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { board, win, events, errors } = inFullScreen();
  win.visibleThroughExit = true;
  win.maskClearsAtStart = true;
  win.press();
  t.mock.timers.tick(580);
  win.finishExit();
  assert.equal(win.isVisible(), true, "the window reads as shown, though macOS has not put it back");
  assert.equal(win.isFullScreen(), false);
  t.mock.timers.tick(FRAME * 2);
  assert.equal(win.calls.includes("hide"), false, "not hidden on the first frames: no show yet");
  assert.equal(board.leaving, true, "still waiting: a press still does nothing");
  assert.equal(win.press(), true);
  win.putBack();
  assert.equal(win.calls.includes("hide"), false, "nor inside the show event");
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false", "hide", "setOpacity 1"],
                   "hidden at the first frame after the show, then the opacity is back");
  assert.equal(win.deadImage, false);
  assert.equal(board.hiddenByClose, true);
  assert.equal(board.leaving, false);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.deepEqual(errors(), []);
  win.emit("show");
  t.mock.timers.tick(10000);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], "a later show does nothing: the wait is over");
});

test("a window that ends the exit with no show event (covered by another) is hidden 300 ms after leave-full-screen, not before", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { board, win, events, errors } = inFullScreen();
  win.visibleThroughExit = true;
  win.press();
  t.mock.timers.tick(500);
  win.finishExit();
  t.mock.timers.tick(40);
  win.putBack(false);
  t.mock.timers.tick(BACK_WITHOUT_SHOW - 40 - FRAME);
  assert.equal(win.calls.includes("hide"), false, "no hide before the 300 ms");
  assert.equal(board.leaving, true);
  t.mock.timers.tick(FRAME * 2);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], "hidden at the first frame past the 300 ms");
  assert.equal(win.deadImage, false);
  assert.equal(win.opacity, 1);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.deepEqual(errors(), []);
});

test("a show event before leave-full-screen does not count: the window waits for the one after it", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { win, events } = inFullScreen();
  win.visibleThroughExit = true;
  win.press();
  t.mock.timers.tick(100);
  win.emit("show");
  t.mock.timers.tick(400);
  win.finishExit();
  t.mock.timers.tick(FRAME * 3);
  assert.equal(win.calls.includes("hide"), false, "the early show was not taken as macOS's last step");
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"]);
  assert.equal(win.deadImage, false);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
});

// what the real-window run showed (window-close.test.cts W3): a red button pressed while
// the person's own exit slides (the green button) found isFullScreen() already false, so it
// was a plain hide in the middle of macOS's exit, and macOS put the window back up at the
// exit's end, 0.6 s after the close
test("a close during the person's own exit from full screen (the green button) waits for the exit's end and macOS's last step, then hides once", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { board, win, events, errors } = made();
  win.visibleThroughExit = true;
  win.setFullScreen(true);
  win.calls.length = 0;
  t.mock.timers.tick(5000);
  win.personExit();
  assert.equal(win.isFullScreen(), false, "the bit is already clear");
  t.mock.timers.tick(50);
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, ["setOpacity 0"], "see-through, nothing hidden, and no second exit asked for");
  assert.equal(board.leaving, true);
  assert.deepEqual(events(), ["closed-from-full-screen"]);
  t.mock.timers.tick(500);
  assert.equal(win.press(), true, "a second press during the exit");
  assert.deepEqual(win.calls, ["setOpacity 0"], "does nothing more");
  win.finishExit();
  t.mock.timers.tick(FRAME * 2);
  assert.equal(win.calls.includes("hide"), false, "not before macOS has put the window back");
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls, ["setOpacity 0", "hide", "setOpacity 1"]);
  assert.equal(win.deadImage, false);
  assert.equal(win.shown, false);
  assert.equal(board.hiddenByClose, true);
  assert.equal(board.reenterFullScreen, false, "the person had left full screen: a reopen brings it back out of it");
  assert.deepEqual(errors(), []);
  win.calls.length = 0;
  board.reopen("activate");
  assert.deepEqual(win.calls, ["setOpacity 1", "show"]);
});

test("a close right after an exit has ended, before macOS has put the window back, waits for it too; after it, a close is a plain hide", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { board, win, events, errors } = made();
  win.visibleThroughExit = true;
  win.setFullScreen(true);
  t.mock.timers.tick(5000);
  win.personExit();
  t.mock.timers.tick(550);
  win.finishExit();
  t.mock.timers.tick(5);
  win.calls.length = 0;
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, ["setOpacity 0"], "not hidden in the gap before macOS's last step");
  t.mock.timers.tick(FRAME * 2);
  assert.equal(win.calls.includes("hide"), false);
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls, ["setOpacity 0", "hide", "setOpacity 1"]);
  assert.equal(win.deadImage, false);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.deepEqual(errors(), []);
  // once macOS has put the window back, a close is the plain one
  board.reopen("activate");
  win.calls.length = 0;
  t.mock.timers.tick(5000);
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, ["hide"]);
});

test("with no show event after an exit, a close 300 ms after leave-full-screen or later is a plain hide", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { win, events } = made();
  win.setFullScreen(true);
  win.personExit();
  win.finishExit();
  win.putBack(false);
  t.mock.timers.tick(BACK_WITHOUT_SHOW);
  win.calls.length = 0;
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, ["hide"]);
  assert.equal(win.deadImage, false);
  assert.deepEqual(events(), ["hidden"]);
});

test("the exit ends but macOS never puts the window back: at the 2 second backstop nothing is hidden, an error line is written, and a dock click reopens it", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, state, events, errors } = inFullScreen();
  win.press();
  t.mock.timers.tick(100);
  win.finishExit();
  t.mock.timers.tick(1899);
  assert.equal(win.calls.includes("hide"), false, "waiting, a frame at a time");
  assert.equal(board.leaving, true);
  t.mock.timers.tick(1);
  assert.equal(win.calls.includes("hide"), false, "the backstop never hides");
  assert.equal(win.deadImage, false);
  assert.equal(win.opacity, 1, "nothing is left see-through");
  assert.equal(board.leaving, false);
  assert.equal(errors().length, 1);
  assert.equal(errors()[0].event, "hide-from-full-screen-failed");
  assert.equal(errors()[0].exited, true);
  assert.equal(errors()[0].visible, false);
  assert.equal(errors()[0].full_screen, false);
  // the window is not on the screen, so it stays a closed window: a dock click is what puts it up, in full screen
  assert.equal(board.hiddenByClose, true);
  assert.equal(board.needsReopen(), true);
  assert.equal(board.reenterFullScreen, true);
  t.mock.timers.tick(10000);
  assert.equal(win.calls.includes("hide"), false, "no timer is left to do more");
  win.putBack();
  win.calls.length = 0;
  board.reopen("activate");
  assert.deepEqual(win.calls, ["setOpacity 1", "show", "setFullScreen true"]);
  assert.equal(win.fullScreen, true);
  assert.equal(state.reopened, 1);
  assert.deepEqual(events(), ["closed-from-full-screen", "hide-from-full-screen-failed", "reopened"]);
});

test("presses during the wait after leave-full-screen do nothing more, and the window is hidden once", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events, errors } = inFullScreen();
  win.press();
  win.finishExit();
  t.mock.timers.tick(FRAME * 2);
  const after = win.calls.slice();
  assert.equal(win.press(), true, "the close is still prevented");
  assert.equal(win.press(), true);
  t.mock.timers.tick(FRAME * 2);
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, after, "no second exit, no hide, no opacity change");
  assert.equal(win.deadImage, false);
  assert.equal(board.leaving, true);
  assert.deepEqual(events(), ["closed-from-full-screen"], "no second closed-from-full-screen line");
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls.filter(c => c === "hide"), ["hide"], "hidden exactly once");
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden"]);
  assert.equal(win.deadImage, false);
  t.mock.timers.tick(10000);
  assert.deepEqual(errors(), []);
  assert.equal(win.opacity, 1);
});

test("a dock click during the wait wins: the window is shown at full opacity, back in full screen, and nothing is hidden", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, state, events, errors } = inFullScreen();
  win.press();
  win.finishExit();
  t.mock.timers.tick(FRAME * 2);
  assert.equal(win.isVisible(), false, "macOS has not put the window back yet");
  assert.equal(board.needsReopen(), true);
  board.reopen("activate");
  assert.equal(win.opacity, 1);
  assert.equal(win.shown, true);
  assert.equal(board.hiddenByClose, false);
  assert.equal(state.reopened, 1);
  assert.equal(win.fullScreen, true, "the exit is over, so the reopen's full screen runs at once");
  win.putBack();
  t.mock.timers.tick(FRAME * 3);
  t.mock.timers.tick(10000);
  assert.equal(win.calls.includes("hide"), false, "the wait ended without hiding");
  assert.equal(win.shown, true);
  assert.equal(win.opacity, 1);
  assert.equal(win.deadImage, false);
  assert.equal(board.leaving, false);
  assert.equal(board.needsReopen(), false);
  assert.deepEqual(events(), ["closed-from-full-screen", "reopened"]);
  assert.deepEqual(errors(), []);
  // and a red button after that is a close from full screen again
  win.calls.length = 0;
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false"]);
});

test("a window destroyed during the wait after leave-full-screen is left alone: no hide, no error", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, errors } = inFullScreen();
  win.press();
  win.finishExit();
  t.mock.timers.tick(FRAME);
  win.destroyedAlready = true;
  t.mock.timers.tick(5000);
  assert.deepEqual(errors(), []);
  assert.equal(win.calls.includes("hide"), false);
  assert.equal(board.leaving, false);
});

test("a slow exit hitting the 2 second backstop leaves the window up, in full opacity, with an error line, and a later press works", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events, errors } = inFullScreen();
  win.press();
  t.mock.timers.tick(1999);
  assert.equal(win.calls.includes("hide"), false, "before the backstop nothing happens");
  t.mock.timers.tick(1);
  assert.equal(win.calls.includes("hide"), false, "the backstop did not hide a window that still reads as full screen");
  assert.equal(win.deadImage, false);
  assert.equal(win.opacity, 1);
  assert.equal(win.shown, true);
  assert.equal(board.hiddenByClose, false, "it is not a closed window");
  assert.equal(board.needsReopen(), false, "a dock click has nothing to reopen");
  assert.equal(board.reenterFullScreen, false);
  assert.equal(board.leaving, false);
  assert.equal(errors().length, 1);
  assert.equal(errors()[0].kind, "window");
  assert.equal(errors()[0].exited, false);
  assert.equal(errors()[0].full_screen, true);
  assert.equal(errors()[0].visible, false, "macOS had not put the window back either");
  assert.equal(events().includes("hidden"), false);
  // the exit lands late: the window is on the desktop, still shown, and nothing hides it behind the person's back
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(5000);
  assert.equal(win.shown, true);
  assert.equal(win.opacity, 1);
  assert.equal(win.calls.includes("hide"), false);
  // and the next press is a plain close of a window that is not full screen
  assert.equal(win.press(), true);
  assert.equal(win.shown, false);
  assert.equal(win.deadImage, false);
  assert.equal(events().pop(), "hidden");
  assert.equal(errors().length, 1, "no second error line");
});

test("a later press after the backstop gave up works even while the window is still full screen: a fresh exit, see-through again", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events } = inFullScreen();
  win.press();
  t.mock.timers.tick(2000);
  assert.equal(win.opacity, 1);
  win.calls.length = 0;
  win.exiting = false;
  assert.equal(win.press(), true, "the first exit never started or never finished: this is a new close");
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false"]);
  assert.equal(board.leaving, true);
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false", "hide", "setOpacity 1"]);
  assert.equal(win.deadImage, false);
  assert.equal(events().filter(e => e === "hidden").length, 1);
});

test("an exit that lands after the backstop gave up is not listened for: nothing is hidden by it", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { win, events } = inFullScreen();
  win.press();
  t.mock.timers.tick(2000);
  win.finishExit();
  t.mock.timers.tick(0);
  assert.equal(win.calls.filter(c => c === "hide").length, 0, "the late leave-full-screen was not listened for any more");
  assert.deepEqual(events(), ["closed-from-full-screen", "hide-from-full-screen-failed"]);
});

test("the backstop never hides, even a window that no longer reads full screen: macOS may clear that bit before its exit ends", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, events, errors } = inFullScreen();
  win.maskClearsAtStart = true;
  win.press();
  assert.equal(win.isFullScreen(), false, "the exit runs, and the window no longer reads full screen");
  t.mock.timers.tick(2000);
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false", "setOpacity 1"], "no hide in the middle of the exit");
  assert.equal(win.deadImage, false);
  assert.equal(win.opacity, 1, "nothing is left see-through");
  assert.equal(win.shown, true);
  assert.equal(board.hiddenByClose, false);
  assert.equal(board.reenterFullScreen, false);
  assert.equal(board.leaving, false);
  assert.equal(errors().length, 1);
  assert.equal(errors()[0].exited, false);
  assert.equal(errors()[0].full_screen, false);
  // the slow exit lands: the window is on the desktop, shown, and the next press is a plain close
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(5000);
  assert.equal(win.calls.includes("hide"), false);
  assert.equal(win.press(), true);
  assert.equal(win.shown, false);
  assert.equal(win.deadImage, false);
  assert.deepEqual(events(), ["closed-from-full-screen", "hide-from-full-screen-failed", "hidden"]);
});

test("a dock click during the exit wins: the window is shown at full opacity, nothing is hidden, and it comes back in full screen", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, state, events, errors } = inFullScreen();
  win.press();
  assert.equal(board.needsReopen(), true);
  board.reopen("activate");
  assert.equal(win.opacity, 1, "visible again at once");
  assert.equal(win.shown, true);
  assert.equal(board.hiddenByClose, false);
  assert.equal(state.reopened, 1, "the reopen clock starts at the showing");
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(0);
  t.mock.timers.tick(10000);
  assert.equal(win.calls.includes("hide"), false, "the pending hide did not fire after the reopen");
  assert.equal(win.shown, true);
  assert.equal(win.opacity, 1);
  assert.equal(win.fullScreen, true, "the reopen's full screen, asked for during the exit, ran after it");
  assert.equal(board.leaving, false);
  assert.equal(board.needsReopen(), false);
  assert.equal(win.deadImage, false);
  assert.deepEqual(events(), ["closed-from-full-screen", "reopened"]);
  assert.deepEqual(errors(), []);
  // and a red button after that is a close from full screen again
  win.calls.length = 0;
  win.press();
  assert.deepEqual(win.calls, ["setOpacity 0", "setFullScreen false"]);
});

test("a dock click during the exit, then a red button press before the exit ends, is one press that does nothing more", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win } = inFullScreen();
  win.press();
  board.reopen("activate");
  const after = win.calls.slice();
  assert.equal(win.press(), true);
  assert.deepEqual(win.calls, after, "the exit is still under way: no hide in the middle of it");
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.equal(win.deadImage, false);
  assert.equal(win.shown, true, "it is back up in full screen; one more press then closes it");
  assert.equal(win.fullScreen, true);
});

test("a reopen after a finished close from full screen returns to full screen at full opacity", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, state, events } = inFullScreen();
  win.press();
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(FRAME);
  assert.equal(win.shown, false);
  board.reopen("second-instance");
  assert.equal(win.shown, true);
  assert.equal(win.opacity, 1);
  assert.equal(win.fullScreen, true);
  assert.equal(state.reopened, 1);
  assert.deepEqual(events(), ["closed-from-full-screen", "hidden", "reopened"]);
});

test("a window destroyed during the exit is left alone: no hide, no error, no timer that throws", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, errors } = inFullScreen();
  win.press();
  win.destroyedAlready = true;
  t.mock.timers.tick(5000);
  assert.deepEqual(errors(), []);
  assert.equal(win.calls.includes("hide"), false);
  assert.equal(board.leaving, false);
  assert.equal(board.alive(), false);
});

test("quit closes the window for real: with allowClose the close is not prevented, and nothing is hidden", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win } = inFullScreen();
  board.allowClose = true;
  assert.equal(win.press(), false);
  assert.deepEqual(win.calls, []);
  assert.equal(board.leaving, false);
});

test("a window that started closed at login is shown by the Dock at full opacity", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win } = made({ startHidden: true });
  assert.equal(board.needsReopen(), true, "a window started closed at login");
  board.reopen("tray");
  assert.equal(win.opacity, 1);
  assert.equal(win.shown, true);
});

test("a question asked during the exit (a Command + Q right after the red button) puts the window up first, never on a see-through window", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { board, win, state, events, errors } = inFullScreen();
  const q = new LeaveQuestion(win as unknown as Electron.BrowserWindow,
                              { log: () => {}, present: () => board.reopen("leave"), why: () => "quit" });
  win.press();
  assert.equal(win.opacity, 0);
  sheets.length = 0;
  q.answer();
  assert.deepEqual(sheets, [{ shown: true, opacity: 1 }], "the sheet hangs on a window in full view");
  assert.equal(board.hiddenByClose, false);
  assert.equal(state.reopened, 1);
  win.finishExit();
  win.putBack();
  t.mock.timers.tick(0);
  t.mock.timers.tick(5000);
  assert.equal(win.calls.includes("hide"), false, "the pending hide does not take the window, or its question, away");
  assert.equal(win.deadImage, false);
  assert.equal(win.opacity, 1);
  assert.equal(win.fullScreen, true, "back in full screen, as any reopen of it is");
  assert.deepEqual(events(), ["closed-from-full-screen", "reopened"]);
  assert.deepEqual(errors(), []);
});

test("the page's question puts up a hidden window, and leaves a window in full view as it is", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const hidden of [false, true]) {
    const { win } = made();
    let presented = 0;
    const q = new LeaveQuestion(win as unknown as Electron.BrowserWindow, { log: () => {}, present: () => { presented += 1; } });
    if (hidden) win.press();
    q.answer();
    assert.equal(presented, hidden ? 1 : 0, `hidden=${hidden}`);
  }
});

test("the terminal's question and the Quit question put a see-through window up as the page's question does", () => {
  for (const [file, call] of [["main.js", 'boardWindow.reopen("quit")'], ["terminal-panel.js", "this.present()"]]) {
    const text = fs.readFileSync(path.join(__dirname, "../../src", file), "utf8");
    const lines = text.split("\n").filter(l => l.includes(call) && l.includes("isVisible()"));
    assert.equal(lines.length, 1, `${file}: one such line`);
    assert.ok(lines[0].includes("getOpacity() < 1"), `${file}: ${lines[0].trim()}`);
  }
});
