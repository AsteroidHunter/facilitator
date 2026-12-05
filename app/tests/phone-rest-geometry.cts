// Where the phone page stands at rest, from the one number m.html keeps for it:
// each screen edge steps in by half of --sink of that side, and the page is
// laid out at 1 - sink of its full size, its type included. A length the page
// states in page pixels is therefore that many times REST of a real pixel.
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const SINK = parseFloat(/--sink:([\d.]+);/.exec(readFileSync(path.join(__dirname, "..", "m.html"), "utf8"))![1]);
const REST = 1 - SINK;

// the figures a test needs for a screen of this size
function restAt(width: number, height: number) {
  const stepX = width * SINK / 2, stepY = height * SINK / 2;
  // the row's sizes are shares of the screen's width, held at the widest phone's, 440 (m.html, --sw)
  const sw = Math.min(width, 440);
  const dockH = sw * 0.128, dockBot = sw * 0.04, dockAbove = sw * 0.0265;
  return {
    stepX, stepY,
    inset: 6 * REST,              // the card's thin margin from an edge
    // the row of buttons' foot off the screen's bottom: 4% of the screen's width; its buttons are
    // 12.8% of the width and the card's foot (1px over the band's top) stands 2.65% over its top
    dockFoot: dockBot,
    dockH, dockGap: sw * 0.02, dockAbove,
    dockSide: stepX + 16 * REST,  // the row's side off the screen's edge
    band: dockBot + dockH + dockAbove - 1,   // the card's foot off the screen's bottom less that 1px: the row's band
  };
}

module.exports = { SINK, REST, restAt } satisfies Api;
export type Api = { SINK: typeof SINK; REST: typeof REST; restAt: typeof restAt };
