// the board window's and the spotify popup's options (root S7, S16): sandboxed,
// isolated, no node and no preload; throttling stays on so the page's visibility is
// honest (card-logic.js:1070-1077 marks replies read only while visible); a stray
// file drop never navigates. no tabbing identifier, so macOS tabbing stays off
const PAPER = "#F5F4F1";   // the board's paper, manifest.json:9

function boardWindowOptions(bounds, title) {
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
      webSecurity: true,
      spellcheck: true,
      backgroundThrottling: true,
      navigateOnDragDrop: false,
    },
  };
}

function popupOptions(parent) {
  return {
    parent,
    backgroundColor: "#FFFFFF",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  };
}

module.exports = { PAPER, boardWindowOptions, popupOptions };
