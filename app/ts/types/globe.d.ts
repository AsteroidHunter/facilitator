// what the startup globe's script after the curtain (m.html, index.html) tells the
// thread that draws the globe's face. pages only, global, types only

// how the face looks: its side in the screen's own pixels, the coastline's line
// width in the same pixels, and the coastline's colour as the sheet gives it
interface GlobeLook {
  side: number;
  stroke: number;
  colour: string;
}
// the sheet's turn (ld-spin on the strip): how far round it is, out of 1, at the
// moment at (performance.timeOrigin + performance.now()), whether it goes on from
// there, and how long one turn takes in ms. a change of state carries only the last two
interface GlobeTurn {
  progress?: number;
  duration?: number;
  running: boolean;
  at: number;
}
// one message to the face's thread: the canvas and the coastline come once, first
interface GlobeMessage {
  canvas?: OffscreenCanvas;
  land?: string;
  look?: GlobeLook;
  turn?: GlobeTurn;
}
