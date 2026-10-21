// the terminal panel's place in the board window: across the bottom, 95 in a hundred
// of the window's width in its middle, standing as far up from the bottom as in from
// each side, as tall as the person last made it, never shorter than a few lines and
// never so tall that no board is left above it. the first height is a share of the
// room over that gap. expanded by its green button it keeps its width and its foot
// and takes nine tenths of the window's height, the magic box's share of the window
// when it expands (MagicBox.BIG.mac, app/magic-box.js), whose nine tenths across
// would make the panel narrower than it already is
const MIN_HEIGHT = 120;
const BOARD_LEFT = 120;
const FIRST_SHARE = 0.4;
const WIDTH_SHARE = 0.95;
const BIG_SHARE = 0.9;
// the box's zoom, which is a card picture's (CARD_PICTURE_MS and CARD_PICTURE_EASE in
// app/card-logic.js): 300 ms, quick to set off and long to settle, with no overshoot.
// turned round on its way, it goes back in the time it had spent, never under 0.4
// of the whole (cardPictureTurn)
const BIG_MS = 300;
const BIG_EASE = [0.25, 1, 0.5, 1];
const TURN_LEAST = 0.4;
// the panel's corner: the conversation card's (body.focus main in app/index.html)
const ROUND = 7;

// the gap between the panel and the window's sides, and under it
function sideGap(width) {
  return Math.round(width * (1 - WIDTH_SHARE) / 2);
}

// the room for the panel: the window's height less the gap under it
function panelRoom([width, height]) {
  return Math.max(0, height - sideGap(width));
}

function panelHeight(wanted, roomHeight) {
  const most = Math.max(MIN_HEIGHT, roomHeight - BOARD_LEFT);
  const want = Number.isFinite(wanted) && wanted > 0 ? wanted : Math.round(roomHeight * FIRST_SHARE);
  return Math.round(Math.max(MIN_HEIGHT, Math.min(most, want)));
}

// expanded, never nearer the window's top than the gap under it
function panelBounds([width, height], wanted, big = false) {
  const gap = sideGap(width);
  const room = panelRoom([width, height]);
  const h = big ? Math.min(Math.round(height * BIG_SHARE), Math.max(0, height - 2 * gap))
                : Math.min(room, panelHeight(wanted, room));
  return { x: gap, y: room - h, width: width - 2 * gap, height: h };
}

// a dragged edge: dy points down shortens the panel
function dragged(height, dy, roomHeight) {
  return panelHeight(height - dy, roomHeight);
}

// cubic-bezier(x1, y1, x2, y2) at time t, as a page's own transition reads it: the
// curve's x solved for t by Newton's steps, bisection where they stall
function bezier([x1, y1, x2, y2], t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const at = (a, b, s) => ((1 - 3 * b + 3 * a) * s + (3 * b - 6 * a)) * s * s + 3 * a * s;
  const slope = (a, b, s) => 3 * (1 - 3 * b + 3 * a) * s * s + 2 * (3 * b - 6 * a) * s + 3 * a;
  let s = t;
  for (let i = 0; i < 8; i++) {
    const d = slope(x1, x2, s);
    if (Math.abs(d) < 1e-6) break;
    const next = s - (at(x1, x2, s) - t) / d;
    if (!(next >= 0 && next <= 1)) break;
    s = next;
  }
  if (Math.abs(at(x1, x2, s) - t) > 1e-5) {
    let lo = 0, hi = 1;
    s = t;
    for (let i = 0; i < 40 && Math.abs(at(x1, x2, s) - t) > 1e-7; i++) {
      if (at(x1, x2, s) < t) lo = s; else hi = s;
      s = (lo + hi) / 2;
    }
  }
  return at(y1, y2, s);
}

// the bounds a move from one place to another has reached at share p of its time:
// each edge eased on its own, so an edge the two places share stays where it is
function between(from, to, p) {
  const k = bezier(BIG_EASE, p);
  const mix = (a, b) => Math.round(a + (b - a) * k);
  const left = mix(from.x, to.x), top = mix(from.y, to.y);
  const right = mix(from.x + from.width, to.x + to.width), bottom = mix(from.y + from.height, to.y + to.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// the share of the whole time a move takes that sets off back from where another,
// which had spent spentMs, has got to: all of it when nothing was moving
function turnShare(spentMs) {
  return spentMs === null || spentMs === undefined ? 1 : Math.min(1, Math.max(TURN_LEAST, spentMs / BIG_MS));
}

function parsePanelState(text) {
  try {
    const s = JSON.parse(text);
    return s && Number.isFinite(s.height) && s.height > 0 ? { height: s.height } : null;
  } catch (e) {
    return null;
  }
}

module.exports = { MIN_HEIGHT, BOARD_LEFT, FIRST_SHARE, WIDTH_SHARE, BIG_SHARE, BIG_MS, BIG_EASE, TURN_LEAST, ROUND,
                   sideGap, panelRoom, panelHeight, panelBounds, dragged, bezier, between, turnShare, parsePanelState };
