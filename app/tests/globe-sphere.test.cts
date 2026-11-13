// The sphere curve on the startup globe the board and the phone draw. The Mac board's
// curtain (index.html) and the phone's (m.html) are the same globe: a circle looking at
// a strip of the world, and over it a face drawn the way a ball shows that strip, at 77
// of 100, on a canvas a worker draws every frame of. This pins what the pages carry,
// with no browser: the face's rules, the strip still turned by the sheet under it, the
// same script after both curtains, and the face's own drawing, run here on a strip
// whose ink is known and compared pixel for pixel with the curve's formula.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..");
const PAGES: string[] = ["index.html", "m.html"];
const CURVE = 77;       // of 100

// a page's inline scripts, in order, as they sit between their tags
function inlineScripts(text: string): string[] {
  return [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/\bsrc\s*=/i.test(m[1])).map(m => m[2]);
}

// the curtain's own markup, from its opening tag to its close, and the script after it
function curtainOf(page: string): { curtain: string; after: string } {
  const text = fs.readFileSync(path.join(ROOT, page), "utf8");
  const from = text.indexOf('<div id="loading"');
  assert.ok(from > 0, page + " has no curtain");
  const end = "      </div>\n    </div>\n  </div>\n</div>\n";
  const to = text.indexOf(end, from) + end.length;
  assert.ok(to > from + end.length, page + "'s curtain does not close where the strip does");
  const tag = "<script>";
  assert.ok(text.startsWith(tag, to), page + ": no script right after the curtain");
  return { curtain: text.slice(from, to), after: text.slice(to + tag.length, text.indexOf("</script>", to)) };
}

for (const page of PAGES) {
  test(page + ": the face's rules, the strip under it and nothing left of the filter", () => {
    const text = fs.readFileSync(path.join(ROOT, page), "utf8");
    for (const rule of ["#loading .face{position:absolute; left:0; top:0; width:100%; height:100%}",
      "#loading .globe.round .earth{visibility:hidden}"])
      assert.equal(text.split(rule).length, 2, page + " does not carry " + rule + " once");
    const { curtain } = curtainOf(page);
    // the strip is the globe's own child again, the shape it is drawn from inside it
    assert.ok(curtain.includes('<div class="globe">\n      <div class="earth">\n        <svg class="coast" viewBox="0 0 1600 400">\n'),
      page + ": the strip is not the globe's own child");
    assert.ok(/<path id="land" vector-effect="non-scaling-stroke" d="[^"]+"/.test(curtain), page + ": no coastline in the strip");
    // the old curve is gone: no filter, no map, no box to hang it on
    for (const gone of ["ld-sphere", 'class="sphere"', "#loading .sphere"])
      assert.equal(text.includes(gone), false, page + " still carries " + gone);
    for (const gone of ["<filter", "feDisplacementMap", "feImage", "data:image"])
      assert.equal(curtain.includes(gone), false, page + "'s curtain still carries " + gone);
    // the turn, the rim, the size and the red are left where they were
    for (const kept of ["animation:ld-spin 5200ms linear infinite", "#loading.down .globe{border-color:#A8442A}",
      "#loading.down .coast{stroke:#A8442A}", "#loading.down .earth{animation-play-state:paused}",
      "@keyframes ld-spin{from{transform:translateX(-50%)} to{transform:translateX(0)}}"])
      assert.ok(text.includes(kept), page + " lost " + kept);
  });
}

test("the board's curtain and the phone's are followed by the same face script", () => {
  const board = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const mac = curtainOf("index.html").after, own = curtainOf("m.html").after;
  // the phone's script after the curtain sets the screen's height first, then the face
  assert.ok(mac.includes("function faceWorker(){"), "the board's curtain script draws no face");
  assert.ok(own.endsWith(mac), "the phone's curtain script does not end with the board's");
  assert.equal(inlineScripts(board).filter(s => s.includes("function faceWorker(){")).length, 1);
  assert.equal(inlineScripts(phone).filter(s => s.includes("function faceWorker(){")).length, 1);
  // what the worker runs is handed over as text: the curtain still asks for no file
  for (const script of [mac, own]) {
    assert.equal(/\bsrc\s*=|href="|import\(|importScripts|fetch\(/.test(script), false, "the face script asks for a file");
    assert.ok(script.includes('new Blob(["(" + String(faceWorker) + ")()"], { type: "text/javascript" })'));
  }
});

// ---- the face's own drawing, run on a strip whose ink is known --------------------------

// the worker's code as the phone page carries it
function workerSource(): string {
  const script = curtainOf("m.html").after;
  const from = script.indexOf("    function faceWorker(){");
  assert.ok(from > 0, "no worker in the curtain's script");
  const to = script.indexOf("\n    }\n", from) + "\n    }".length;
  return script.slice(from, to);
}

// a thread like the worker's: a canvas whose strip of one world is dark in one column
// only, everything else clear, and every frame put on the face kept to be read
function fakeThread(inkColumn: number) {
  const frames: { width: number; data: Uint8ClampedArray }[] = [];
  let clock = 0;
  class Picture {
    width: number; height: number; data: Uint8ClampedArray;
    constructor(width: number, height: number) { this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4); }
  }
  class Pen {
    fill = "#000000";
    lineWidth = 1;
    miterLimit = 10;
    get fillStyle() { return this.fill; }
    set fillStyle(colour: string) { this.fill = colour.toLowerCase(); }
    setTransform() {}
    stroke() {}
    getImageData(_x: number, _y: number, wide: number, high: number) {
      const data = new Uint8ClampedArray(wide * high * 4);
      for (let row = 0; row < high; row++) data[(row * wide + inkColumn) * 4 + 3] = 255;
      return { data };
    }
    createImageData(width: number, height: number) { return new Picture(width, height); }
    putImageData(picture: Picture) { frames.push({ width: picture.width, data: picture.data.slice() }); }
  }
  class Canvas {
    width: number; height: number;
    constructor(width: number, height: number) { this.width = width; this.height = height; }
    getContext() { return new Pen(); }
  }
  const sandbox: Record<string, unknown> = {
    OffscreenCanvas: Canvas, Path2D: class {}, requestAnimationFrame: () => 0,
    performance: { timeOrigin: 0, now: () => clock },
  };
  vm.createContext(sandbox);
  vm.runInContext("(" + workerSource() + ")()", sandbox);
  const say = (data: unknown) => (sandbox.onmessage as (event: { data: unknown }) => void)({ data });
  return { frames, say, Canvas, at: (ms: number) => { clock = ms; } };
}

// where on one world of the strip a pixel of the face is taken from, worked out from the
// curve's own statement: a spot at (x, y), in radii from the centre, shows longitude
// asin(x / cos(lat)) and latitude asin(y), and the face goes 77 percent of the way there from the
// flat strip; the sheet slides the strip by what is left of the turn, in worlds
function source(i: number, j: number, side: number, turned: number): { u: number; v: number } {
  const clamp: (v: number, lo: number, hi: number) => number = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const x = (i + 0.5) / side * 2 - 1, y = (j + 0.5) / side * 2 - 1;
  let sx = x, sy = y;
  if (x * x + y * y < 1) {
    sx = x + CURVE / 100 * ((2 / Math.PI) * Math.asin(clamp(x / Math.sqrt(1 - y * y), -1, 1)) - x);
    sy = y + CURVE / 100 * ((2 / Math.PI) * Math.asin(y) - y);
  }
  const wide = side * 2;
  let u = (sx + 1) / 2 * side - 0.5 + wide * (1 - turned);
  u -= Math.floor(u / wide) * wide;
  return { u, v: (sy + 1) / 2 * side - 0.5 };
}

// the ink a pixel of the face should hold when the strip is dark in one column only,
// read between the strip's two nearest columns as the face does
function inkAt(u: number, column: number, wide: number): number {
  const u0 = Math.floor(u), u1 = u0 + 1 < wide ? u0 + 1 : 0, du = u - u0;
  return (u0 === column ? 255 * (1 - du) : 0) + (u1 === column ? 255 * du : 0);
}

test("the face takes each of its pixels from where the curve says, 77 percent of the way to the ball", () => {
  const side = 64;
  for (const turned of [0, 0.25, 0.6]) {
    // a column of the strip a little right of what the face's middle shows at this point of the turn
    const column = Math.floor((side * 0.6 + side * 2 * (1 - turned)) % (side * 2));
    const thread = fakeThread(column);
    thread.say({ canvas: new thread.Canvas(300, 150), land: "M0 0",
      look: { side, stroke: 2, colour: "#000000" }, turn: { progress: turned, duration: 5200, running: false, at: 0 } });
    const frame = thread.frames.at(-1)!;
    assert.equal(frame.width, side, "the face is not drawn at its own size");
    let inked = 0;
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const { u } = source(i, j, side, turned);
      const want = inkAt(u, column, side * 2), got = frame.data[(j * side + i) * 4 + 3];
      assert.ok(Math.abs(got - want) <= 1, `pixel (${i}, ${j}) at ${turned} of the turn holds ${got}, not ${Math.round(want)}`);
      if (got > 0) inked++;
    }
    assert.ok(inked > side / 2, "the column of ink never reached the face");
  }
});

test("the line bows like a meridian: straight on the flat strip, curved on the face", () => {
  // the column of ink seen at the face's middle row sits further from the centre than
  // the same column at the top and bottom rows, which a flat strip would show in line
  const side = 64, thread = fakeThread(44);
  thread.say({ canvas: new thread.Canvas(300, 150), land: "M0 0",
    look: { side, stroke: 2, colour: "#000000" }, turn: { progress: 0, duration: 5200, running: false, at: 0 } });
  const frame = thread.frames.at(-1)!;
  const across = (j: number) => {
    let sum = 0, weight = 0;
    for (let i = 0; i < side; i++) { const a = frame.data[(j * side + i) * 4 + 3]; sum += a * i; weight += a; }
    return weight ? sum / weight : NaN;
  };
  const middle = across(side / 2), high = across(8), low = across(side - 9);
  assert.ok(Number.isFinite(middle) && Number.isFinite(high) && Number.isFinite(low), "the column is not on the face");
  assert.ok(middle - side / 2 > high - side / 2 + 1 && middle - side / 2 > low - side / 2 + 1,
    `the line does not bow: ${high.toFixed(1)}, ${middle.toFixed(1)}, ${low.toFixed(1)}`);
});

test("the face turns with the sheet's clock, stops where it stands and takes the coastline's colour", () => {
  const side = 48, column = 20, thread = fakeThread(column);
  const darkAt = () => {
    const frame = thread.frames.at(-1)!, row = side / 2;
    for (let i = 0; i < side; i++) if (frame.data[(row * side + i) * 4 + 3] > 127) return i;
    return -1;
  };
  thread.at(1000);
  thread.say({ canvas: new thread.Canvas(300, 150), land: "M0 0",
    look: { side, stroke: 2, colour: "#000000" }, turn: { progress: 0.1, duration: 5200, running: true, at: 1000 } });
  const first = darkAt();
  // a tenth of a turn on: the strip slides a fifth of a world, toward the right
  thread.at(1520);
  thread.say({ look: { side, stroke: 2, colour: "#000000" } });
  const later = darkAt();
  assert.ok(first >= 0 && later > first, `the face did not turn with the clock: ${first} then ${later}`);
  // a failed reading stops it (running false) and reddens it, and time passing moves nothing
  thread.say({ look: { side, stroke: 2, colour: "#A8442A" }, turn: { running: false, at: 1520 } });
  const stopped = darkAt();
  thread.at(4000);
  thread.say({ look: { side, stroke: 2, colour: "#A8442A" } });
  assert.equal(darkAt(), stopped, "the face moved while stopped");
  assert.equal(stopped, later, "the face jumped as it stopped");
  const frame = thread.frames.at(-1)!, k = ((side / 2) * side + stopped) * 4;
  assert.deepEqual([...frame.data.slice(k, k + 3)], [0xA8, 0x44, 0x2A], "the stopped face is not the board's red");
});
