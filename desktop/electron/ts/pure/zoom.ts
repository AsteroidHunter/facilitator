// chromium 152's preset zoom factors (blink kPresetBrowserZoomFactors) and its
// epsilon (kPageZoomEpsilon): the steps chrome's own zoom menu walks (root S7)
const ZOOM_STEPS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const EPSILON = 0.001;

// +1 zoom in, -1 zoom out, 0 actual size; a factor between two steps (a pinch)
// moves to the next step in the chosen direction, and the ends stay where they are
function zoomStep(current: number, direction: number): number {
  if (direction === 0) return 1;
  if (direction > 0) return ZOOM_STEPS.find(z => z > current + EPSILON) ?? current;
  return ZOOM_STEPS.filter(z => z < current - EPSILON).pop() ?? current;
}

module.exports = { ZOOM_STEPS, EPSILON, zoomStep } satisfies Api;
export type Api = { ZOOM_STEPS: typeof ZOOM_STEPS; EPSILON: typeof EPSILON; zoomStep: typeof zoomStep };
