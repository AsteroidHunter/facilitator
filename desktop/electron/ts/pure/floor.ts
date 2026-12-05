// the root's floor, in points, which are css pixels at 100% zoom (root S7). the
// width is the Nov 24 choice, replacing the Sep 27 6:5 rule: 500 lets a small
// window switch to the phone layout, and below 500 the first-open screen's logo
// is cut off. each number is capped to what the window's display can hold: the
// work area's width, and its height less the title bar
const FLOOR_W = 500;
const FLOOR_H = 964;

// frame: the window's size less its content size, read while windowed
function floorFor(workArea: Rect, frame: Size): { content: Size; window: Size } {
  const w = Math.max(1, Math.min(FLOOR_W, workArea.width - frame.w));
  const h = Math.max(1, Math.min(FLOOR_H, workArea.height - frame.h));
  return { content: { w, h }, window: { w: w + frame.w, h: h + frame.h } };
}

// a window's bounds moved back inside a work area, without shrinking it below `min`
function insideWorkArea(bounds: Rect, workArea: Rect): Rect {
  const width = Math.min(bounds.width, workArea.width);
  const height = Math.min(bounds.height, workArea.height);
  const x = Math.min(Math.max(bounds.x, workArea.x), workArea.x + workArea.width - width);
  const y = Math.min(Math.max(bounds.y, workArea.y), workArea.y + workArea.height - height);
  return { x, y, width, height };
}

module.exports = { FLOOR_W, FLOOR_H, floorFor, insideWorkArea } satisfies Api;
export type Api = { FLOOR_W: typeof FLOOR_W; FLOOR_H: typeof FLOOR_H; floorFor: typeof floorFor; insideWorkArea: typeof insideWorkArea };
