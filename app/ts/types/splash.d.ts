// the shapes m-splash.js's launch image is worked out in, for the pages that load it
// (m.html, m-gate.html). pages only, global, types only

// what the launch image is worked out from (splashLayout): the screen's size in its own
// pixels, its device pixel ratio and the logo's width over its height
interface SplashInput {
  screenW: number;
  screenH: number;
  dpr: number;
  logoAspect: number;
}
// the launch image (splashLayout): the canvas in device pixels, the screen, the logo's
// rectangle, the credit line's size and centre, and the media query of the device it is for
interface SplashLayout {
  canvasW: number;
  canvasH: number;
  screenW: number;
  screenH: number;
  logoX: number;
  logoY: number;
  logoW: number;
  logoH: number;
  handleFont: number;
  handleCenterX: number;
  handleCenterY: number;
  media: string;
}
