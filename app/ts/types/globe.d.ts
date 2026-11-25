// what the startup globe's script after the curtain (m.html, index.html) tells the
// drawing of the globe's face, whether it runs on a thread of its own or on the page's.
// pages only, global, types only

// how the face looks: its side in the screen's own pixels, the coastline's line
// width in the same pixels, and the coastline's colour as the sheet gives it
interface GlobeLook {
  side: number;
  stroke: number;
  colour: string;
}
// the turn: how far round it is, out of 1, at the moment at
// (performance.timeOrigin + performance.now()), whether it goes on from there, and
// how long one turn takes in ms. a change of state carries only the last two
interface GlobeTurn {
  progress?: number;
  duration?: number;
  running: boolean;
  at: number;
}
// what the face is drawn on: the thread's canvas, or the page's own, and its pen
type GlobeSurface = OffscreenCanvas | HTMLCanvasElement;
type GlobePen = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
// one message to the face's drawing: the canvas and the coastline come once, first
interface GlobeMessage {
  canvas?: GlobeSurface;
  land?: string;
  look?: GlobeLook;
  turn?: GlobeTurn;
}
