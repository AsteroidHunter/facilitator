// The sphere curve on every globe the board and the phone draw. The Mac board's
// startup curtain (index.html) and the phone's (m.html) are the same globe: a circle
// looking at a strip of the world, which a filter now bends the way a ball bends a
// map, at 77 of 100. This pins what the pages carry, with no browser: the filter's
// scale, the map it bends by (recomputed here from its own formula and compared pixel
// for pixel), and the strip standing inside the sphere that carries the filter.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..");
const PAGES: string[] = ["index.html", "m.html"];
const SIDE = 256;       // the map's pixels across, and down
const CURVE = 77;       // of 100

// the map as it is worked out: for each spot on the ball's face, in radii from the
// centre, where on the flat strip it came from. red is the sideways move and green
// the up and down move, 128 for none, each scaled by the largest move there is
function formula(): { pixels: Uint8Array; largest: number } {
  const clamp: (v: number, lo: number, hi: number) => number = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const dx = new Float32Array(SIDE * SIDE), dy = new Float32Array(SIDE * SIDE);
  let largest = 0;
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const x = (i + 0.5) / SIDE * 2 - 1, y = (j + 0.5) / SIDE * 2 - 1;
    if (x * x + y * y >= 1) continue;
    const across = (2 / Math.PI) * Math.asin(clamp(x / Math.sqrt(1 - y * y), -1, 1));
    const down = (2 / Math.PI) * Math.asin(y);
    dx[j * SIDE + i] = across - x; dy[j * SIDE + i] = down - y;
    largest = Math.max(largest, Math.abs(across - x), Math.abs(down - y));
  }
  const pixels = new Uint8Array(SIDE * SIDE * 3);
  for (let k = 0; k < SIDE * SIDE; k++) {
    pixels[k * 3] = Math.round((0.5 + dx[k] / (2 * largest)) * 255);
    pixels[k * 3 + 1] = Math.round((0.5 + dy[k] / (2 * largest)) * 255);
    pixels[k * 3 + 2] = 128;
  }
  return { pixels, largest };
}

// an 8-bit RGB PNG with no interlace, read back to its pixels
function readPng(bytes: Buffer): { width: number; height: number; pixels: Uint8Array } {
  assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG", "the map is not a PNG");
  let at = 8, width = 0, height = 0;
  const data: Buffer[] = [];
  while (at < bytes.length) {
    const size = bytes.readUInt32BE(at), kind = bytes.toString("ascii", at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + size);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      assert.deepEqual([body[8], body[9], body[12]], [8, 2, 0], "the map is not 8-bit RGB without interlace");
    }
    if (kind === "IDAT") data.push(body);
    at += 12 + size;
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * 3, pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= 3 ? pixels[y * stride + x - 3] : 0, up = y ? pixels[(y - 1) * stride + x] : 0;
      const corner = x >= 3 && y ? pixels[(y - 1) * stride + x - 3] : 0;
      let value = raw[y * (stride + 1) + 1 + x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const guess = left + up - corner, dl = Math.abs(guess - left), du = Math.abs(guess - up), dc = Math.abs(guess - corner);
        value += dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      }
      pixels[y * stride + x] = value & 255;
    }
  }
  return { width, height, pixels };
}

// the curtain's own markup, from its opening tag to the strip's closing
function curtainOf(page: string): string {
  const text = fs.readFileSync(path.join(ROOT, page), "utf8");
  const from = text.indexOf('<div id="loading"');
  assert.ok(from > 0, page + " has no curtain");
  const to = text.indexOf("</svg>\n      </div></div>", from);
  assert.ok(to > from, page + "'s strip is not inside the sphere");
  return text.slice(from, to);
}

for (const page of PAGES) {
  test(page + ": the filter, the sphere that carries it and the strip inside it", () => {
    const text = fs.readFileSync(path.join(ROOT, page), "utf8");
    // the sphere is the box the filter is on, clipped to the circle so the filter's
    // box is the globe and not the whole strip, and the strip is its only child
    assert.equal(text.split("#loading .sphere{position:absolute; inset:0; overflow:hidden; filter:url(#ld-sphere)}").length, 2,
      page + " does not carry the sphere's rule once");
    const curtain = curtainOf(page);
    assert.ok(curtain.includes('<div class="globe">\n      <div class="sphere"><div class="earth">\n'),
      page + ": the strip does not stand inside the sphere inside the globe");
    // the filter is the first thing in the curtain, so it is there from the first paint
    assert.ok(curtain.indexOf('<filter id="ld-sphere"') < curtain.indexOf('<div class="scene">'),
      page + ": the filter does not come before the scene");
    assert.ok(curtain.includes('<feDisplacementMap in="SourceGraphic" in2="map" scale="0.6219" xChannelSelector="R" yChannelSelector="G"/>'),
      page + ": the displacement is not red and green at 0.6219");
    assert.ok(curtain.includes('primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB"'),
      page + ": the filter does not work in the globe's own units and in sRGB");
    // the turn, the rim, the size and the red are left where they were
    for (const kept of ["animation:ld-spin 5200ms linear infinite", "#loading.down .globe{border-color:#A8442A}",
      "#loading.down .coast{stroke:#A8442A}", "#loading.down .earth{animation-play-state:paused}"])
      assert.ok(text.includes(kept), page + " lost " + kept);
  });

  test(page + ": the map is the sphere's own, at 77 of its largest move", () => {
    const curtain = curtainOf(page);
    const found = /<feImage [^>]*href="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(curtain);
    assert.ok(found, page + ": the filter has no map written into it");
    const map = readPng(Buffer.from(found![1], "base64"));
    assert.deepEqual([map.width, map.height], [SIDE, SIDE]);
    const want = formula();
    assert.equal(Buffer.compare(Buffer.from(map.pixels), Buffer.from(want.pixels)), 0,
      page + ": the map is not the one the formula gives");
    const scale = /<feDisplacementMap [^>]*scale="([0-9.]+)"/.exec(curtain)![1];
    assert.equal(scale, (CURVE / 100 * want.largest).toFixed(4), page + ": the scale is not 77 of the largest move");
  });
}

test("the board's curtain and the phone's carry the same filter", () => {
  const [mac, phone] = PAGES.map(page => {
    const curtain = curtainOf(page);
    return curtain.slice(curtain.indexOf("<svg "), curtain.indexOf('<div class="scene">'));
  });
  assert.equal(mac, phone);
});
