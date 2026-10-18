// the terminal panel's place in the board window: across the bottom, as tall as the
// person last made it, never shorter than a few lines and never so tall that no
// board is left above it. the first height is a share of the window
const MIN_HEIGHT = 120;
const BOARD_LEFT = 120;
const FIRST_SHARE = 0.4;

function panelHeight(wanted, contentHeight) {
  const most = Math.max(MIN_HEIGHT, contentHeight - BOARD_LEFT);
  const want = Number.isFinite(wanted) && wanted > 0 ? wanted : Math.round(contentHeight * FIRST_SHARE);
  return Math.round(Math.max(MIN_HEIGHT, Math.min(most, want)));
}

function panelBounds([width, height], wanted) {
  const h = Math.min(height, panelHeight(wanted, height));
  return { x: 0, y: height - h, width, height: h };
}

// a dragged edge: dy points down shortens the panel
function dragged(height, dy, contentHeight) {
  return panelHeight(height - dy, contentHeight);
}

function parsePanelState(text) {
  try {
    const s = JSON.parse(text);
    return s && Number.isFinite(s.height) && s.height > 0 ? { height: s.height } : null;
  } catch (e) {
    return null;
  }
}

module.exports = { MIN_HEIGHT, BOARD_LEFT, FIRST_SHARE, panelHeight, panelBounds, dragged, parsePanelState };
