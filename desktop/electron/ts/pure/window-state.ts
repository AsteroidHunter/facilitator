// the window's saved place (root S7): <userData>/window-state.json holds the normal,
// not full-screen, bounds and whether the window was in full screen. the first
// launch fills the work area of the display under the pointer, in full screen when
// the board's run.config.json says app_fullscreen: true; a later one takes
// the saved bounds when they overlap some display's work area by at least 200 by
// 200 points, moved inside that work area if they stick out
const { insideWorkArea }: import("./floor").Api = require("./floor");

const MIN_OVERLAP = 200;

function parseState(text: string): SavedState | null {
  try {
    const s = JSON.parse(text);
    const b = s && s.bounds;
    if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return null;
    return { bounds: { x: b.x, y: b.y, width: b.width, height: b.height }, fullScreen: s.fullScreen === true };
  } catch (e) {
    return null;
  }
}

function serializeState(bounds: Rect, fullScreen: boolean): string {
  return JSON.stringify({ bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
                          fullScreen: !!fullScreen }) + "\n";
}

function overlap(a: Rect, b: Rect): Size {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? { w, h } : { w: 0, h: 0 };
}

// saved: parseState's answer or null; workAreas: every display's work area;
// pointerWorkArea: the work area of the display under the mouse pointer;
// firstFullScreen: the board's app_fullscreen (facilitator run opens its window full
// screen with it), which only a launch with no saved place follows
function chooseBounds(saved: SavedState | null, workAreas: Rect[], pointerWorkArea: Rect, firstFullScreen = false): SavedState & { restored: boolean } {
  if (saved) {
    let best: Rect | null = null, bestArea = 0;
    for (const wa of workAreas) {
      const o = overlap(saved.bounds, wa);
      if (o.w >= MIN_OVERLAP && o.h >= MIN_OVERLAP && o.w * o.h > bestArea) {
        best = wa;
        bestArea = o.w * o.h;
      }
    }
    if (best) return { bounds: insideWorkArea(saved.bounds, best), fullScreen: saved.fullScreen, restored: true };
  }
  const wa = pointerWorkArea;
  return { bounds: { x: wa.x, y: wa.y, width: wa.width, height: wa.height }, fullScreen: !!firstFullScreen,
           restored: false };
}

module.exports = { parseState, serializeState, chooseBounds, MIN_OVERLAP } satisfies Api;
export type Api = { parseState: typeof parseState; serializeState: typeof serializeState; chooseBounds: typeof chooseBounds; MIN_OVERLAP: typeof MIN_OVERLAP };
