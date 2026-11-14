// The ball on the startup globe the board and the phone draw. The Mac board's curtain
// (index.html) and the phone's (m.html) are the same globe: a circle looking at a strip
// of the world, and over it a face drawn as a ball, on a canvas a worker draws every
// frame of: the coastline put on a sphere and seen straight on, the far half hidden,
// turning on an axis tilted 17.12 degrees and leaning 59 degrees of the way from
// sideways toward the viewer, the rim shaded from the upper left, the coastline thinner
// toward the rim in five bands, and the circle as thick as the band nearest the rim.
// This pins what the pages carry, with no browser: the face's rules, the strip still
// turned by the sheet under it, the same script after both curtains, and the face's
// own drawing, run here on a pen that keeps every line it is given.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..");
const PAGES: string[] = ["index.html", "m.html"];
const RAD = Math.PI / 180;
const TILT = 17.12, LEAN = 59;          // degrees: from upright, and from sideways toward the viewer
const BANDS = [0.44, 0.58, 0.72, 0.86, 1];   // each band's share of the coastline's width, rim first
const SHADE = 0.32;                     // the rim's grey at its darkest

// numbers the same to within float rounding
function near(got: unknown[], want: number[], what: string) {
  assert.ok(got.length >= want.length && want.every((w, k) => Math.abs(Number(got[k]) - w) < 1e-9),
    `${what}: ${got.slice(0, want.length).join(", ")}, not ${want.join(", ")}`);
}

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
      "#loading .globe.round{border-width:0}", "#loading .globe.round .earth{visibility:hidden}"])
      assert.equal(text.split(rule).length, 2, page + " does not carry " + rule + " once");
    const { curtain } = curtainOf(page);
    // the strip is the globe's own child, the shape it is drawn from inside it
    assert.ok(curtain.includes('<div class="globe">\n      <div class="earth">\n        <svg class="coast" viewBox="0 0 1600 400">\n'),
      page + ": the strip is not the globe's own child");
    assert.ok(/<path id="land" vector-effect="non-scaling-stroke" d="[^"]+"/.test(curtain), page + ": no coastline in the strip");
    // the old curve is gone: no filter, no map, no box to hang it on
    for (const gone of ["ld-sphere", 'class="sphere"', "#loading .sphere"])
      assert.equal(text.includes(gone), false, page + " still carries " + gone);
    for (const gone of ["<filter", "feDisplacementMap", "feImage", "data:image"])
      assert.equal(curtain.includes(gone), false, page + "'s curtain still carries " + gone);
    // the turn, the size and the red are left where they were
    for (const kept of ["animation:ld-spin 5200ms linear infinite", "#loading.down .globe{border-color:#A8442A}",
      "#loading.down .coast{stroke:#A8442A}", "#loading.down .earth{animation-play-state:paused}",
      "@keyframes ld-spin{from{transform:translateX(-50%)} to{transform:translateX(0)}}"])
      assert.ok(text.includes(kept), page + " lost " + kept);
  });

  test(page + ": the circle is as thick as the coastline in its band nearest the rim", () => {
    const text = fs.readFileSync(path.join(ROOT, page), "utf8");
    const globe = /#loading \.globe\{([^}]*)\}/.exec(text)![1];
    const border = /border:([\d.]+)vmin solid #000000/.exec(globe);
    const coast = /#loading \.coast\{[^}]*stroke-width:([\d.]+)vmin\}/.exec(text);
    assert.ok(border && coast, page + ": no circle or no coastline width in vmin");
    assert.ok(Math.abs(Number(border[1]) - Number(coast[1]) * BANDS[0]) < 1e-9,
      `${page}: the circle is ${border[1]}vmin, not ${BANDS[0]} of the coastline's ${coast[1]}vmin`);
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
  for (const script of [mac, own]) {
    // what the worker runs is handed over as text: the curtain still asks for no file
    assert.equal(/\bsrc\s*=|href="|import\(|importScripts|fetch\(/.test(script), false, "the face script asks for a file");
    assert.ok(script.includes('new Blob(["(" + String(faceWorker) + ")()"], { type: "text/javascript" })'));
    // the strip's 77 percent face is gone
    assert.equal(/CURVE|0\.77|Math\.asin/.test(script), false, "the face script still carries the strip's curve");
    // the sheet's circle comes off before the face is measured, so the face is the whole globe
    const start = script.slice(script.indexOf("const start = () => {"), script.indexOf("const stop = () => {"));
    assert.ok(start.indexOf('globe.classList.add("round")') >= 0 &&
      start.indexOf('globe.classList.add("round")') < start.indexOf("look(face)"), "the face is measured inside the sheet's circle");
  }
});

// ---- the face's own drawing, on a pen that keeps every line -------------------------------

// the worker's code as the phone page carries it
function workerSource(): string {
  const script = curtainOf("m.html").after;
  const from = script.indexOf("    function faceWorker(){");
  assert.ok(from > 0, "no worker in the curtain's script");
  const to = script.indexOf("\n    }\n", from) + "\n    }".length;
  return script.slice(from, to);
}

// the real coastline, as both pages carry it
function realLand(): string {
  return /<path id="land" vector-effect="non-scaling-stroke" d="([^"]+)"/.exec(curtainOf("m.html").curtain)![1];
}

type Point = [number, number];
type Op = { op: string; args: unknown[]; lineWidth: number; strokeStyle: string; lineCap: string; lineJoin: string };

// a thread like the worker's, whose pen keeps everything it is told to draw, in frames
function fakeThread() {
  const log: Op[] = [];
  let clock = 0;
  class Path {
    ops: { op: "move" | "line"; at: Point }[] = [];
    moveTo(x: number, y: number) { this.ops.push({ op: "move", at: [x, y] }); }
    lineTo(x: number, y: number) { this.ops.push({ op: "line", at: [x, y] }); }
  }
  class Picture {
    width: number; height: number; data: Uint8ClampedArray;
    constructor(width: number, height: number) { this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4); }
  }
  class Canvas {
    width: number; height: number; picture: Picture | null = null;
    constructor(width: number, height: number) { this.width = width; this.height = height; }
    getContext() { return new Pen(this); }
  }
  class Pen {
    canvas: Canvas;
    lineWidth = 1; strokeStyle = "#000000"; lineCap = "butt"; lineJoin = "miter";
    constructor(canvas: Canvas) { this.canvas = canvas; }
    keep(op: string, args: unknown[]) {
      log.push({ op, args, lineWidth: this.lineWidth, strokeStyle: this.strokeStyle, lineCap: this.lineCap, lineJoin: this.lineJoin });
    }
    clearRect(...args: unknown[]) { this.keep("clearRect", args); }
    save() { this.keep("save", []); }
    restore() { this.keep("restore", []); }
    beginPath() { this.keep("beginPath", []); }
    arc(...args: unknown[]) { this.keep("arc", args); }
    clip() { this.keep("clip", []); }
    drawImage(...args: unknown[]) { this.keep("drawImage", args); }
    stroke(...args: unknown[]) { this.keep("stroke", args); }
    createImageData(width: number, height: number) { return new Picture(width, height); }
    putImageData(picture: Picture) { this.canvas.picture = picture; }
  }
  const sandbox: Record<string, unknown> = {
    OffscreenCanvas: Canvas, Path2D: Path, requestAnimationFrame: () => 0,
    performance: { timeOrigin: 0, now: () => clock },
  };
  vm.createContext(sandbox);
  vm.runInContext("(" + workerSource() + ")()", sandbox);
  const say = (data: unknown) => (sandbox.onmessage as (event: { data: unknown }) => void)({ data });
  // the last frame drawn: everything from its clearing on
  const last = () => log.slice(log.map(o => o.op).lastIndexOf("clearRect"));
  return { log, say, last, Canvas, at: (ms: number) => { clock = ms; } };
}

// a frame's coastline: each band's pieces, as the points drawn from and to, in band order
function shoresOf(frame: Op[]): { width: number; colour: string; pieces: [Point, Point][] }[] {
  const clip = frame.findIndex(o => o.op === "clip"), restore = frame.findIndex(o => o.op === "restore");
  return frame.slice(clip, restore).filter(o => o.op === "stroke").map(o => {
    const ops = (o.args[0] as { ops: { op: string; at: Point }[] }).ops, pieces: [Point, Point][] = [];
    let from: Point | null = null;
    for (const step of ops) {
      if (step.op === "line" && from) pieces.push([from, step.at]);
      from = step.at;
    }
    return { width: o.lineWidth, colour: o.strokeStyle, pieces };
  });
}

// a point on the drawn face, back on the ball: across, up, and toward the viewer
function onBall([x, y]: Point, c: number, r: number): [number, number, number] {
  const X = (x - c) / r, Y = (c - y) / r;
  return [X, Y, Math.sqrt(Math.max(0, 1 - X * X - Y * Y))];
}

// a path through these places, longitude and latitude in degrees, on the flat map's own
// measure: one world 800 by 400, x 0 at 180 degrees west and y 0 at the North Pole
function mapPath(places: [number, number][], closed = false): string {
  const at = ([lon, lat]: [number, number]) => ((lon + 180) / 360 * 800) + " " + ((90 - lat) / 180 * 400);
  return "M" + at(places[0]) + places.slice(1).map(p => " L" + at(p)).join("") + (closed ? " Z" : "");
}

// the axis as set above: TILT from upright, LEAN of the way from leaning right toward the viewer
const AXIS: [number, number, number] = [Math.sin(TILT * RAD) * Math.cos(LEAN * RAD), Math.cos(TILT * RAD), Math.sin(TILT * RAD) * Math.sin(LEAN * RAD)];

// one frame of a face side across with a coastline line wide, at this point of the turn
function drawn(land: string, turned: number, side = 300, stroke = 4, colour = "#000000") {
  const thread = fakeThread();
  thread.say({ canvas: new thread.Canvas(300, 150), land,
    look: { side, stroke, colour }, turn: { progress: turned, duration: 5200, running: false, at: 0 } });
  const ring = stroke * BANDS[0];
  return { thread, frame: thread.last(), c: side / 2, r: side / 2 - ring, ring };
}

test("the face is the circle, the grey and the coastline inside it, and the circle as thick as the rim's band", () => {
  const side = 300, stroke = 4, { frame, c, r, ring } = drawn(realLand(), 0.3, side, stroke);
  assert.deepEqual(frame.map(o => o.op), ["clearRect", "save", "beginPath", "arc", "clip", "drawImage",
    "stroke", "stroke", "stroke", "stroke", "stroke", "restore", "beginPath", "arc", "stroke"]);
  assert.deepEqual(frame[0].args, [0, 0, side, side], "the face is not cleared whole");
  // inside the circle: the grey, then the coastline in five bands, rim first, each its share of the line
  near(frame[3].args, [c, c, r], "the face is not clipped to the inside of the circle");
  const bands = shoresOf(frame);
  assert.deepEqual(bands.map(b => +b.width.toFixed(6)), BANDS.map(k => +(stroke * k).toFixed(6)), "the bands' widths");
  for (const o of frame.filter(o => o.op === "stroke")) {
    assert.equal(o.lineCap, "round");
    assert.equal(o.lineJoin, "round");
  }
  // the circle: centred on the face, its outer edge the face's edge, as wide as the rim's band
  const circle = frame.at(-1)!, arc = frame.at(-2)!;
  near(arc.args, [c, c, c - ring / 2], "the circle is not drawn just inside the face's edge");
  assert.ok(Math.abs(circle.lineWidth - stroke * BANDS[0]) < 1e-9, `the circle is ${circle.lineWidth} wide, not ${stroke * BANDS[0]}`);
  assert.equal(circle.lineWidth, bands[0].width, "the circle is not as thick as the coastline beside the rim");
  assert.equal(circle.strokeStyle, "#000000");
});

test("the real coastline is on the ball: inside the circle, and each band holds the depth it is drawn for", () => {
  for (const turned of [0, 0.25, 0.5, 0.75]) {
    const { frame, c, r } = drawn(realLand(), turned);
    const bands = shoresOf(frame);
    let pieces = 0;
    bands.forEach((band, b) => {
      for (const [from, to] of band.pieces) {
        for (const p of [from, to]) assert.ok(Math.hypot(p[0] - c, p[1] - c) <= r * (1 + 1e-6), `a point off the ball at ${turned}`);
        const depth = (onBall(from, c, r)[2] + onBall(to, c, r)[2]) / 2;
        assert.ok(depth >= b / 5 - 0.01 && depth <= (b + 1) / 5 + 0.01,
          `a piece ${depth.toFixed(3)} deep is in band ${b} at ${turned} of the turn`);
        pieces++;
      }
      assert.ok(band.pieces.length > 0, `band ${b} is empty at ${turned} of the turn`);
    });
    // about half the world's 4769 points face out at any time
    assert.ok(pieces > 1000 && pieces < 4769, `${pieces} pieces of coastline at ${turned} of the turn`);
  }
});

test("the axis leans 17.12 degrees from upright, 59 degrees of that toward the viewer, and holds still as it turns", () => {
  // the North Pole, a line along the top edge of the flat map, is one point on the ball
  const pole = "M100 0 L300 0 L500 0";
  for (const turned of [0, 0.2, 0.55, 0.9]) {
    const { frame, c, r } = drawn(pole, turned);
    const points = shoresOf(frame).flatMap(b => b.pieces.flat());
    assert.ok(points.length > 0, "the pole is not drawn");
    for (const p of points) {
      assert.ok(Math.abs((p[0] - c) / r - AXIS[0]) < 1e-5 && Math.abs((c - p[1]) / r - AXIS[1]) < 1e-5,
        `the pole is at (${((p[0] - c) / r).toFixed(4)}, ${((c - p[1]) / r).toFixed(4)}), not (${AXIS[0].toFixed(4)}, ${AXIS[1].toFixed(4)}), at ${turned}`);
    }
  }
});

test("the equator is the great circle square to the axis, hidden behind and cut at the rim", () => {
  const places: [number, number][] = [];
  for (let lon = -180; lon < 180; lon += 2) places.push([lon, 0]);
  const { frame, c, r } = drawn(mapPath(places, true), 0.15);
  const points = shoresOf(frame).flatMap(b => b.pieces.flat());
  assert.ok(points.length > 50, "the equator is not drawn");
  let onRim = 0;
  for (const p of points) {
    const [x, y, z] = onBall(p, c, r);
    assert.ok(Math.abs(x * AXIS[0] + y * AXIS[1] + z * AXIS[2]) < 1e-4, "a point of the equator is off its circle");
    if (Math.abs(Math.hypot(p[0] - c, p[1] - c) - r) < 1e-6 * r) onRim++;
  }
  // the far half is left out, so the front half meets the rim at its two ends
  assert.ok(onRim >= 2, "the equator is not cut where it meets the rim");
  // and what lies wholly behind the ball draws nothing: a small square round the place
  // straight behind the one facing out at the strip's start (90 degrees east)
  const behind = drawn(mapPath([[85, -5], [95, -5], [95, 5], [85, 5]], true), 0);
  assert.equal(shoresOf(behind.frame).flatMap(b => b.pieces).length, 0, "the far side of the ball is drawn");
});

test("it turns eastward with the strip: what faces out is what the strip's middle shows", () => {
  // at a point of the turn the strip's middle shows longitude -90 - 360 * turned; on the
  // ball that place on the equator stands in the same spot all the way round, the spot of
  // the equator nearest the viewer, give or take the degree the tilt moves it
  const spot = (turned: number, lon: number) => {
    const { frame, c, r } = drawn(mapPath([[lon, 0], [lon + 0.01, 0]]), turned);
    const points = shoresOf(frame).flatMap(b => b.pieces.flat());
    assert.ok(points.length > 0, `longitude ${lon} is not drawn at ${turned}`);
    return onBall(points[0], c, r);
  };
  const facing = (turned: number) => -90 - 360 * turned;
  const wrap = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;
  const first = spot(0, facing(0));
  // the place on the equator nearest the viewer: the view's own line, square to the axis
  const near = [-AXIS[2] * AXIS[0], -AXIS[2] * AXIS[1], 1 - AXIS[2] * AXIS[2]], n = Math.hypot(...near);
  const apart = Math.acos(Math.min(1, (first[0] * near[0] + first[1] * near[1] + first[2] * near[2]) / n)) / RAD;
  assert.ok(apart < 2, `what faces out at the strip's start is ${apart.toFixed(2)} degrees from the middle of the face`);
  for (const turned of [0.1, 0.37, 0.8]) {
    const now = spot(turned, wrap(facing(turned)));
    assert.ok(Math.hypot(now[0] - first[0], now[1] - first[1]) < 1e-5, `the facing longitude moved at ${turned}`);
  }
  // east of the facing place is to the right, and as the turn goes on a place moves right
  assert.ok(spot(0.3, wrap(facing(0.3) + 30))[0] > first[0] + 0.3, "east is not to the right");
  assert.ok(spot(0.31, wrap(facing(0.3)))[0] > spot(0.3, wrap(facing(0.3)))[0], "a place does not move left to right as the ball turns");
});

test("the rim is grey away from the light at the upper left, at most 32 of 100, the middle white", () => {
  const side = 300, stroke = 4, { frame, c, r } = drawn("M0 0", 0, side, stroke);
  const sheet = frame.find(o => o.op === "drawImage")!.args as [{ width: number; picture: { data: Uint8ClampedArray } }, number, number];
  const [image, x, y] = sheet;
  assert.equal(image.width, Math.ceil(r * 2) + 2, "the grey is not drawn for the face's size");
  assert.ok(Math.abs(x + image.width / 2 - c) < 1e-9 && Math.abs(y + image.width / 2 - c) < 1e-9, "the grey is not centred on the face");
  const wide = image.width, o = wide / 2, data = image.picture.data;
  const grey = (nx: number, ny: number) => data[(Math.floor(o - ny * r) * wide + Math.floor(o + nx * r)) * 4 + 3];
  const most = Math.max(...Array.from({ length: wide * wide }, (_, k) => data[k * 4 + 3]));
  assert.equal(most, Math.round(255 * SHADE), "the darkest grey is not 32 of 100");
  for (let k = 0; k < wide * wide; k++) assert.deepEqual([...data.slice(k * 4, k * 4 + 3)], [0, 0, 0], "the grey is not black at a strength");
  const lean = 0.99 / Math.SQRT2;
  assert.equal(grey(lean, -lean), most, "the lower right of the rim is not the darkest");
  assert.ok(grey(-lean, lean) < 8, "the upper left of the rim, toward the light, is not light");
  assert.ok(grey(-0.45, 0.5) === 0, "the spot facing the light is not white");
  assert.ok(grey(0, 0) <= 2, "the middle of the face is not white");
  assert.equal(data[3], 0, "the grey reaches past the ball");
});

test("the face turns with the sheet's clock, stops where it stands and takes the coastline's colour", () => {
  const thread = fakeThread(), side = 120, stroke = 2, land = realLand();
  const firstPoint = () => shoresOf(thread.last()).flatMap(b => b.pieces.flat())[0];
  thread.at(1000);
  thread.say({ canvas: new thread.Canvas(300, 150), land,
    look: { side, stroke, colour: "rgb(0, 0, 0)" }, turn: { progress: 0.1, duration: 5200, running: true, at: 1000 } });
  const first = shoresOf(thread.last());
  // a tenth of a turn on, the coastline has moved
  thread.at(1520);
  thread.say({ look: { side, stroke, colour: "rgb(0, 0, 0)" } });
  const later = shoresOf(thread.last());
  assert.notDeepEqual(later.map(b => b.pieces), first.map(b => b.pieces), "the face did not turn with the clock");
  const greyRunning = thread.last().find(o => o.op === "drawImage")!.args[0];
  // a failed reading stops it (running false) and reddens it, and time passing moves nothing
  thread.say({ look: { side, stroke, colour: "rgb(168, 68, 42)" }, turn: { running: false, at: 1520 } });
  const stopped = shoresOf(thread.last());
  assert.deepEqual(stopped.map(b => b.pieces), later.map(b => b.pieces), "the face jumped as it stopped");
  const held = firstPoint();
  thread.at(4000);
  thread.say({ look: { side, stroke, colour: "rgb(168, 68, 42)" } });
  assert.deepEqual(firstPoint(), held, "the face moved while stopped");
  const frame = thread.last();
  for (const o of frame.filter(o => o.op === "stroke"))
    assert.equal(o.strokeStyle, "rgb(168, 68, 42)", "a line of the stopped face is not the board's red");
  // the grey is the same grey, not reddened
  assert.equal(frame.find(o => o.op === "drawImage")!.args[0], greyRunning, "the grey changed with the red");
  // a reading gets through: it turns again from where it stood, in black
  thread.say({ look: { side, stroke, colour: "rgb(0, 0, 0)" }, turn: { running: true, at: 4000 } });
  assert.deepEqual(firstPoint(), held, "the face jumped as it turned again");
  thread.at(4300);
  thread.say({ look: { side, stroke, colour: "rgb(0, 0, 0)" } });
  assert.notDeepEqual(firstPoint(), held, "the face did not turn again");
  assert.ok(thread.last().filter(o => o.op === "stroke").every(o => o.strokeStyle === "rgb(0, 0, 0)"));
});
