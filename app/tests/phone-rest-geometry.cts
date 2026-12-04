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
  return {
    stepX, stepY,
    inset: 6 * REST,              // the card's thin margin from an edge
    // the row of buttons' foot off the screen's bottom: its buttons are 93% of 48 and it stands
    // centred between the card's foot (1px over the band's top) and the screen's edge
    dockFoot: (stepY + 1) / 2 + (68 - 48 * 0.93) / 2 * REST,
    dockSide: stepX + 16 * REST,  // the row's side off the screen's edge
    band: stepY + 68 * REST,      // the card's foot off the screen's bottom: the row's band of 68
  };
}

module.exports = { SINK, REST, restAt } satisfies Api;
export type Api = { SINK: typeof SINK; REST: typeof REST; restAt: typeof restAt };
