// the board window tells its page whether the window is in full screen (ts/board-window.ts), with no window on
// any screen: a stand-in electron and window. the word is sent as the window enters full screen (true), as it
// leaves (false), and again after every load with the state then; nothing else is sent on that channel
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { EventEmitter }: typeof import("node:events") = require("node:events");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");

const WORK_AREA = { x: 0, y: 25, width: 1512, height: 945 };
const sent: [string, unknown][] = [];

class FakeWindow extends EventEmitter {
  static last: FakeWindow | null = null;
  fullScreen = false;
  webContents = Object.assign(new EventEmitter(), {
    getURL: () => "about:blank", send: (channel: string, value: unknown) => { sent.push([channel, value]); },
    getZoomFactor: () => 1, navigationHistory: { clear: () => {} }, mainFrame: { executeJavaScript: async () => null },
  });
  options: unknown;
  constructor(options: unknown) { super(); this.options = options; FakeWindow.last = this; }
  loadURL() { return Promise.resolve(); }
  isDestroyed() { return false; }
  isFullScreen() { return this.fullScreen; }
  isMinimized() { return false; }
  isVisible() { return true; }
  isFocused() { return true; }
  getOpacity() { return 1; }
  restore() {}
  getSize() { return [1200, 900]; }
  getContentSize() { return [1200, 872]; }
  getBounds() { return { x: 100, y: 100, width: 1200, height: 900 }; }
  getNormalBounds() { return { x: 100, y: 100, width: 1200, height: 900 }; }
  setMinimumSize() {}
  setContentSize() {}
  setBounds() {}
  setOpacity() {}
  setFullScreen() {}
  show() {}
  showInactive() {}
  hide() {}
}
const screenStandIn = Object.assign(new EventEmitter().setMaxListeners(0), {
  getAllDisplays: () => [{ workArea: WORK_AREA }],
  getDisplayNearestPoint: () => ({ workArea: WORK_AREA }),
  getDisplayMatching: () => ({ workArea: WORK_AREA }),
  getCursorScreenPoint: () => ({ x: 0, y: 0 }),
});
const ELECTRON = require.resolve("electron");
require.cache[ELECTRON] = { id: ELECTRON, filename: ELECTRON, loaded: true,
                            exports: { BrowserWindow: FakeWindow, screen: screenStandIn, dialog: {} } } as NodeJS.Module;
const { BoardWindow }: import("../../ts/board-window").Api = require("../../src/board-window");

const folders: string[] = [];
after(() => { for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true }); });

function made() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "board-window-fullscreen-word-"));
  folders.push(folder);
  const board = new BoardWindow({
    stateFile: path.join(folder, "window-state.json"), title: "Facilitator", origin: () => null,
    log: () => {}, onFullScreenChange: () => {}, onReopen: () => {},
  });
  board.create();
  sent.length = 0;
  return { board, win: FakeWindow.last! };
}
const words = () => sent.filter(([c]) => c === "facilitator-window-fullscreen").map(([, v]) => v);

test("entering full screen sends true, leaving sends false", () => {
  const { win } = made();
  win.fullScreen = true; win.emit("enter-full-screen");
  win.fullScreen = false; win.emit("leave-full-screen");
  assert.deepEqual(words(), [true, false]);
});

test("a page that finishes loading is told the state the window is in then", () => {
  const { win, board } = made();
  win.webContents.emit("did-finish-load");
  assert.deepEqual(words(), [false], "a plain window: told windowed");
  win.fullScreen = true; win.emit("enter-full-screen");
  win.webContents.emit("did-finish-load");
  assert.deepEqual(words(), [false, true, true], "in full screen after a reload: told full screen again");
  assert.equal(board.fullScreenNow, true);
});
