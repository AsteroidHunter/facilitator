// The margin left of a ticket (--pin-margin on #page) is written only when it moves by half a
// pixel or more. WebKit reports the shut drawer's edge through its transform with a rounding of
// its own, so the shut drawer and the open one measure 0.09px apart, and --pin-margin inherits:
// written each time, every open's first move and every landing restyled the whole page. The real
// fitPinMargin runs in a VM against stand-in parts: the measures are the ones the iPhone
// Simulator gave. No browser, layout engine or server: this proves when the page writes the
// margin, not what a phone paints.
// PHONE_PIN_SOURCE runs the same checks on an old copy of m.html (on today's page the first case fails).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const HTML = readFileSync(process.env.PHONE_PIN_SOURCE || path.join(__dirname, "..", "m.html"), "utf8");

// from the step's constant through the closing brace of fitPinMargin; an old page has no constant, so from the variable
const FROM = HTML.includes("const PIN_MARGIN_STEP") ? "const PIN_MARGIN_STEP" : "let pinMargin = -1;";
const START = HTML.indexOf(FROM), END = HTML.indexOf("function fitList(", START);
assert.ok(START >= 0 && END > START, "fitPinMargin is missing from the page");
const SOURCE = HTML.slice(START, END);

// what WebKit gave on the iPhone Simulator (402px wide): the shut drawer and the open one
const SHUT = { left: -342.6709899902344, transform: "matrix(1, 0, 0, 1, -370.868347, -16.52)" };
const OPEN = { left: 28.109375, transform: "matrix(1, 0, 0, 1, 0, -409.519989)" };

type Measure = { left: number; transform: string };
// a page the settings may draw back about its middle (scale), and the drawer in a state of its own
function parts(startScale = 1) {
  const writes: string[] = [];
  let scale = startScale;
  const drawer: Measure = { left: 0, transform: "none" };
  const page = {
    style: { setProperty(name: string, value: string) { if (name === "--pin-margin") writes.push(value); } },
    getBoundingClientRect: () => ({ left: 201 - 402 * scale / 2, width: 402 * scale }),
  };
  const tickets = { getBoundingClientRect: () => ({ left: drawer.left }) };
  const matrix = (text: string) => {
    const m = /^matrix\(([^)]*)\)$/.exec(text);
    const n = m ? m[1].split(",").map(Number) : [1, 0, 0, 1, 0, 0];
    return { a: n[0], m41: n[4] };
  };
  const context = vm.createContext({
    page, tickets,
    getComputedStyle: (el: unknown) => ({ transform: el === page ? (scale === 1 ? "none" : `matrix(${scale}, 0, 0, ${scale}, 0, 0)`) : drawer.transform }),
    DOMMatrix: function (text: string) { return matrix(text); },
  });
  const fit: () => void = vm.runInContext(SOURCE + "\n;fitPinMargin", context);
  // the drawer in a state, `further` px further in, as the page measures it: drawn back by the scale about the page's middle
  const stand = (state: Measure, further = 0) => {
    const layout = state.left - matrix(state.transform).m41 + further;   // where the drawer is laid, in the page's own size
    drawer.transform = state.transform;
    drawer.left = 201 + scale * (layout + matrix(state.transform).m41 - 201);
  };
  return { writes, fit, stand, scaleTo: (to: number) => { scale = to; } };
}

test("the shut and open measures WebKit gives one drawer write the margin once", () => {
  const { writes, fit, stand } = parts();
  for (const state of [SHUT, OPEN, SHUT, OPEN]) { stand(state); fit(); }
  assert.deepEqual(writes, ["28.2px"]);
});

test("a drawer laid 3 px further in writes it again", () => {
  const { writes, fit, stand } = parts();
  for (const state of [SHUT, OPEN]) { stand(state); fit(); }
  assert.deepEqual(writes, ["28.2px"]);
  for (const state of [SHUT, OPEN, SHUT]) { stand(state, 3); fit(); }
  assert.deepEqual(writes, ["28.2px", "31.2px"]);
});

test("the settings' scale is taken back as before", () => {
  // measured while the page is drawn back to .985, the margin is the page's own
  const drawn = parts(.985);
  drawn.stand(SHUT); drawn.fit();
  assert.deepEqual(drawn.writes, ["28.2px"]);
  // and the page going back and forth between its sizes writes nothing new
  const { writes, fit, stand, scaleTo } = parts();
  stand(SHUT); fit();
  scaleTo(.985); stand(OPEN); fit(); stand(SHUT); fit();
  scaleTo(1); stand(OPEN); fit();
  assert.deepEqual(writes, ["28.2px"]);
});
