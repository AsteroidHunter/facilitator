// the block caret the Mac pages draw over a field (index.html, page.html,
// onboarding.html): a font's measures, and where the caret stands. pages only,
// global, types only

// a font's measures (fmetrics): its ascent and its line box, and where the canvas
// can say them, its bounding box and the height of its capitals
interface FontMetrics {
  asc: number;
  boxH: number;
  fbA?: number;
  fbD?: number;
  capH?: number;
}
// where the caret stands (fieldCaret, ceCaret): its left edge, its baseline, the font's
// size and measures, the width of the letter under it when known, the field's scale
// and the box it is clipped to
interface CaretBox {
  x: number;
  base: number;
  fs: number;
  fbA?: number;
  fbD?: number;
  capH?: number;
  width?: number | null;
  scaleX: number;
  clip: DOMRect;
}
