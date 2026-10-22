// the terminal panel's place in the board window: 95 in a hundred of the window's
// width in its middle, risen from below the window's foot, its own foot running on
// past the window's out of view, so only its top corners show. the part that shows is
// as tall as the person last made it, never shorter than a few lines and never so tall
// that no board is left above it; the first height is a share of the window. expanded
// by its green button it keeps its width and takes nine tenths of the window's height,
// the magic box's share of the window when it expands (MagicBox.BIG.mac,
// app/magic-box.js), whose nine tenths across would make the panel narrower than it
// already is. it slides up from below the foot as it opens and back down as it
// closes, and expands and comes back, on the box's zoom
const MIN_HEIGHT = 120;
const BOARD_LEFT = 120;
const FIRST_SHARE = 0.4;
const WIDTH_SHARE = 0.95;
const BIG_SHARE = 0.9;
// the box's zoom, which is a card picture's (CARD_PICTURE_MS and CARD_PICTURE_EASE in
// app/card-logic.js): 300 ms, quick to set off and long to settle, with no overshoot.
// turned round on its way, it goes back in the time it had spent, never under 0.4
// of the whole (cardPictureTurn). with Reduce motion nothing travels: the box fades
// where it stands, quickly (BIG_FADE_MS in app/index.html, on ease)
const BIG_MS = 300;
const BIG_EASE: CubicBezier = [0.25, 1, 0.5, 1];
const TURN_LEAST = 0.4;
const FADE_MS = 160;
// the panel's corner: the conversation card's (body.focus main in app/index.html)
const ROUND = 7;
// how far the panel's foot runs on below the window's: twice its corner, so its
// bottom corners, the glass's light in them (11px) and its bottom rim never show
const BELOW = 2 * ROUND;

// the gap between the panel and the window's sides
function sideGap(width: number): number {
  return Math.round(width * (1 - WIDTH_SHARE) / 2);
}

// the height of the part that shows
function panelHeight(wanted: number | null, contentHeight: number): number {
  const most = Math.max(MIN_HEIGHT, contentHeight - BOARD_LEFT);
  const want = Number.isFinite(wanted) && wanted! > 0 ? wanted! : Math.round(contentHeight * FIRST_SHARE);
  return Math.round(Math.max(MIN_HEIGHT, Math.min(most, want)));
}

// the panel's bounds, its foot BELOW under the window's
function panelBounds([width, height]: number[], wanted: number | null, big = false): Rect {
  const gap = sideGap(width);
  const shown = big ? Math.round(height * BIG_SHARE) : Math.min(height, panelHeight(wanted, height));
  return { x: gap, y: height - shown, width: width - 2 * gap, height: shown + BELOW };
}

// where it slides up from and back down to: the same panel, its top on the window's foot
function belowBounds([width, height]: number[], wanted: number | null, big = false): Rect {
  return { ...panelBounds([width, height], wanted, big), y: height };
}

// a dragged edge: dy points down shortens the part that shows
function dragged(height: number, dy: number, contentHeight: number): number {
  return panelHeight(height - dy, contentHeight);
}

// cubic-bezier(x1, y1, x2, y2) at time t, as a page's own transition reads it: the
// curve's x solved for t by Newton's steps, bisection where they stall
function bezier([x1, y1, x2, y2]: CubicBezier, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const at = (a: number, b: number, s: number) => ((1 - 3 * b + 3 * a) * s + (3 * b - 6 * a)) * s * s + 3 * a * s;
  const slope = (a: number, b: number, s: number) => 3 * (1 - 3 * b + 3 * a) * s * s + 2 * (3 * b - 6 * a) * s + 3 * a;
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
function between(from: Rect, to: Rect, p: number): Rect {
  const k = bezier(BIG_EASE, p);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
  const left = mix(from.x, to.x), top = mix(from.y, to.y);
  const right = mix(from.x + from.width, to.x + to.width), bottom = mix(from.y + from.height, to.y + to.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// the share of the whole time a move takes that sets off back from where another,
// which had spent spentMs, has got to: all of it when nothing was moving
function turnShare(spentMs: number | null | undefined): number {
  return spentMs === null || spentMs === undefined ? 1 : Math.min(1, Math.max(TURN_LEAST, spentMs / BIG_MS));
}

function parsePanelState(text: string): { height: number } | null {
  try {
    const s = JSON.parse(text);
    return s && Number.isFinite(s.height) && s.height > 0 ? { height: s.height } : null;
  } catch (e) {
    return null;
  }
}

module.exports = { MIN_HEIGHT, BOARD_LEFT, FIRST_SHARE, WIDTH_SHARE, BIG_SHARE, BIG_MS, BIG_EASE, TURN_LEAST, FADE_MS,
                   ROUND, BELOW, sideGap, panelHeight, panelBounds, belowBounds, dragged, bezier, between, turnShare,
                   parsePanelState } satisfies Api;
export type Api = { MIN_HEIGHT: typeof MIN_HEIGHT; BOARD_LEFT: typeof BOARD_LEFT; FIRST_SHARE: typeof FIRST_SHARE; WIDTH_SHARE: typeof WIDTH_SHARE; BIG_SHARE: typeof BIG_SHARE; BIG_MS: typeof BIG_MS; BIG_EASE: typeof BIG_EASE; TURN_LEAST: typeof TURN_LEAST; FADE_MS: typeof FADE_MS; ROUND: typeof ROUND; BELOW: typeof BELOW; sideGap: typeof sideGap; panelHeight: typeof panelHeight; panelBounds: typeof panelBounds; belowBounds: typeof belowBounds; dragged: typeof dragged; bezier: typeof bezier; between: typeof between; turnShare: typeof turnShare; parsePanelState: typeof parsePanelState };
