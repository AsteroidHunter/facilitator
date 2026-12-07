// Decode the actual embedded image without a browser or image-library dependency.
const assert: typeof import("node:assert/strict") = require('node:assert/strict');
const { test }: typeof import("node:test") = require('node:test');
const { readFileSync }: typeof import("node:fs") = require('node:fs');
const path: typeof import("node:path") = require('node:path');
const { inflateSync }: typeof import("node:zlib") = require('node:zlib');
const vm: typeof import("node:vm") = require('node:vm');
const page = readFileSync(path.join(__dirname, '..', 'm.html'), 'utf8');

function decodePNG(png: Buffer, expect: number[]) {
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const data = [];
  let width!: number, height!: number;
  for (let offset = 8; offset < png.length;) {
    const size = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + size);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      assert.deepEqual([...body.subarray(8)], [8, 6, 0, 0, 0], '8-bit RGBA, no interlace');
    }
    if (type === 'IDAT') data.push(body);
    offset += size + 12;
    if (type === 'IEND') { assert.equal(offset, png.length); break; }
  }
  assert.deepEqual([width, height], expect);
  const raw = inflateSync(Buffer.concat(data)), stride = width * 4;
  assert.equal(raw.length, height * (stride + 1));
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    assert.ok(filter <= 4);
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const left = x >= 4 ? pixels[at - 4] : 0;
      const up = y ? pixels[at - stride] : 0;
      const corner = y && x >= 4 ? pixels[at - stride - 4] : 0;
      const p = left + up - corner;
      const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner);
      const paeth = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      const prediction = [0, left, up, Math.floor((left + up) / 2), paeth][filter];
      pixels[at] = (raw[y * (stride + 1) + 1 + x] + prediction) & 255;
    }
  }
  return pixels;
}

// the squid's own bounds in the logo source: the first pixels that are more than faint noise
function inkBounds(pixels: Buffer, width: number, height: number) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (pixels[(y * width + x) * 4 + 3] > 2) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

test('the settings squid is an embedded PNG of the new logo cut to its bounds', () => {
  const button = /<button id="setbtn"[^>]*>([\s\S]*?)<\/button>/.exec(page);
  assert.ok(button);
  const images = [...button[1].matchAll(/<img\b[^>]*src="([^"]+)"[^>]*>/g)];
  assert.equal(images.length, 1);
  assert.match(images[0][1], /^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
  assert.doesNotMatch(button[1], /srcset=|\/m-splash-squid\.png/);
  const pixels = decodePNG(Buffer.from(images[0][1].split(',')[1], 'base64'), [123, 120]);
  // assets/squid-logo-grid.txt (one character per block, the squid filling the grid) cut to
  // 123x120 by app/tools/squid-logo/build_logo.py: every pixel is whole ink or whole
  // background in one of the squid's flat colours, never a blend. The cut is checked here
  // against the grid: each pixel must be the class most of its area covers there.
  const flat = new Set();
  for (let i = 0; i < pixels.length; i += 4) {
    assert.ok(pixels[i + 3] === 0 || pixels[i + 3] === 255, 'an edge pixel is a blend: alpha ' + pixels[i + 3]);
    if (pixels[i + 3]) flat.add(pixels.subarray(i, i + 3).join(','));
  }
  assert.deepEqual([...flat].sort(), ['0,0,0', '255,156,46', '255,247,176'], 'the squid has more than its two colours and the eye shine');
  const rows = readFileSync(path.join(__dirname, '..', 'assets', 'squid-logo-grid.txt'), 'utf8').split('\n').filter(Boolean);
  assert.deepEqual([rows[0].length, rows.length], [71, 69], 'the squid grid changed size');
  assert.ok(rows.every(r => r.length === 71 && /^[.o#s]+$/.test(r)), 'the squid grid holds other characters or ragged rows');
  const colour: Record<string, string> = { o: '255,156,46', '#': '0,0,0', s: '255,247,176' };
  const SAMPLE = 8;
  let wrong = 0;
  for (let y = 0; y < 120; y++) for (let x = 0; x < 123; x++) {
    const votes: Record<string, number> = { '.': 0, o: 0, '#': 0, s: 0 };
    for (let j = 0; j < SAMPLE; j++) for (let i = 0; i < SAMPLE; i++) {
      const gx = Math.floor((x + (i + 0.5) / SAMPLE) * 71 / 123), gy = Math.floor((y + (j + 0.5) / SAMPLE) * 69 / 120);
      votes[rows[gy][gx]]++;
    }
    const ink = ['o', '#', 's'].sort((p, q) => votes[q] - votes[p])[0];
    const o = (y * 123 + x) * 4;
    const expected = votes['.'] * 2 > SAMPLE * SAMPLE ? 'clear' : colour[ink];
    const got = pixels[o + 3] === 0 ? 'clear' : pixels.subarray(o, o + 3).join(',');
    if (got !== expected) wrong++;
  }
  assert.ok(wrong / (123 * 120) < 0.02, 'the embedded squid is not the new logo: ' + wrong + ' of ' + 123 * 120 + ' pixels differ from the grid');
  // and it is the squid cut to its bounds: ink touches all four edges
  const edge = inkBounds(pixels, 123, 120);
  assert.ok(edge.x <= 1 && edge.y <= 1 && edge.x + edge.w >= 122 && edge.y + edge.h >= 119, 'the cut leaves empty margin: ' + JSON.stringify(edge));
});

test('the lockup is the same picture on the board, the sign-in page and the setup screen', () => {
  const root = path.join(__dirname, '..');
  const uri = (file: string, pattern: RegExp) => {
    const m = pattern.exec(readFileSync(path.join(root, file), 'utf8'));
    assert.ok(m, file + ' has no lockup');
    return Buffer.from(m[1], 'base64');
  };
  const board = uri('index.html', /<img id="npmark" src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
  const gate = uri('m-gate.html', /<img[^>]*src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
  const setup = readFileSync(path.join(root, '..', 'desktop', 'electron', 'src', 'setup', 'mark.png'));
  assert.ok(board.equals(gate), 'the board and the sign-in page carry different lockups');
  assert.ok(board.equals(setup), 'the setup screen\'s mark.png is not the board\'s lockup');
});

test('the settings squid keeps its size, accessible button and click action', () => {
  assert.match(page, /<button id="setbtn" class="dockbtn round qn-glass" type="button" title="Settings" aria-label="Settings"><span class="squidmark" aria-hidden="true">/);
  assert.match(page, /#dock \.squidmark\{[^}]*height:calc\(var\(--dock-icon\) \* 30 \/ 22\); aspect-ratio:123 \/ 120/);
  assert.match(page, /#dock \.squidmark img\{display:block; width:100%; height:100%\}/);
  let click!: () => void, opened;
  const settings = {};
  const handler = page.split('\n').find(line => line.startsWith('document.getElementById("setbtn").addEventListener("click"'));
  assert.ok(handler);
  vm.runInNewContext(handler, {
    document: { getElementById(id: string) { assert.equal(id, 'setbtn'); return {
      addEventListener(type: string, fn: () => void) { assert.equal(type, 'click'); click = fn; }
    }; } }, settings, showMenu(menu: unknown) { opened = menu; }
  });
  click();
  assert.equal(opened, settings);
});
