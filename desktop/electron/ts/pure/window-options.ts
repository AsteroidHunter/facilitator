// the board window's and the spotify popup's options (root S7, S16): sandboxed,
// isolated and no node; the board window's one preload gives its page what Chrome
// gives it and electron does not (board/board-preload.js), and the popup has none;
// throttling stays on so the page's visibility is honest (card-logic.js:1070-1077
// marks replies read only while visible); a stray file drop never navigates. no
// tabbing identifier, so macOS tabbing stays off
const PAPER = "#F5F4F1";   // the board's paper, manifest.json:9

function boardWindowOptions(bounds: Rect, title: string, preload: string): WindowOptions {
  return {
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    show: false,
    backgroundColor: PAPER,
    title,
    fullscreenable: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload,
      webSecurity: true,
      spellcheck: true,
      backgroundThrottling: true,
      navigateOnDragDrop: false,
    },
  };
}

// background: a test run's popup, made hidden and then shown without activating the
// app, since electron's own showing of a new window makes the app the active one
function popupOptions(parent: Electron.BrowserWindow, background = false): WindowOptions {
  return {
    parent,
    show: !background,
    backgroundColor: "#FFFFFF",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  };
}

module.exports = { PAPER, boardWindowOptions, popupOptions } satisfies Api;
export type Api = { PAPER: typeof PAPER; boardWindowOptions: typeof boardWindowOptions; popupOptions: typeof popupOptions };
