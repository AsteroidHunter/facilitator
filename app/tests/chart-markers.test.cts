// The line picture's marks (the tag on the day Facilitator was first started,
// the quiet start's note, the high point's note) never meet one another, the
// data or the plot's edges, whatever the year looks like. No browser: the
// home-widgets.js placement (posterMarks) is run on made-up years, and the
// picture itself is painted on a recording context to see its leaders.
const assert: typeof import("node:assert/strict") = require('node:assert/strict');
const { test }: typeof import("node:test") = require('node:test');
const fs: typeof import("node:fs") = require('node:fs');
const path: typeof import("node:path") = require('node:path');
const vm: typeof import("node:vm") = require('node:vm');
const SOURCE = fs.readFileSync(path.join(process.env.HOME_SOURCE_ROOT || path.resolve(__dirname, '..'), 'home-widgets.js'), 'utf8');
function widgets(): any {
  const ctx: any = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SOURCE, ctx);
  return ctx.TokenWidgets;
}
const W = widgets();

function daysEnding(last: string, n: number, total: (k: number) => number) {
  const end = Date.parse(last + 'T00:00:00Z');
  return Array.from({ length: n }, (_, k) => {
    const date = new Date(end - (n - 1 - k) * 864e5).toISOString().slice(0, 10);
    return { date, total: total(k), input: 0, cache_write: 0, cache_read: 0, output: 0, claude: 0, codex: 0 };
  });
}
// a year that starts quiet and grows to a high peak, with spikes on the way
const grows = (n: number, peakAt = n - 6) => (k: number) => (k < 13 ? 2e5 : 1e7 + (k / n) ** 3 * 1.2e9 * (1 + 0.4 * Math.sin(k)) + (k === peakAt ? 9e8 : 0));
const CASES: Record<string, { days: any[]; installed: string | null }> = {};
const at = (days: any[], k: number) => days[W.pictureStart(days) + k].date;
{
  const base = (n: number, f: (k: number) => number) => daysEnding('2026-11-25', n, f);
  const a = base(330, grows(330));
  CASES['a full year: installed in August, the high point after it'] = { days: a, installed: '2026-08-02' };
  const b = base(330, grows(330));
  CASES['installed a week before the end, the high point on the last days'] = { days: b, installed: '2026-11-18' };
  CASES['installed on the very first day shown'] = { days: base(330, grows(330)), installed: null };
  CASES['installed on the very first day shown'].installed = at(CASES['installed on the very first day shown'].days, 0);
  const c = base(330, k => (k < 13 ? 2e5 : k === 200 ? 5e9 : 1e8 + k * 1e6));
  CASES['installed on the high point\'s own day'] = { days: c, installed: '' };
  CASES['installed near the high point (a few days before)'] = { days: c, installed: '' };
  CASES['the high point on the very last day'] = { days: base(330, k => (k < 13 ? 2e5 : 1e7 * (1 + k / 40))), installed: '2026-06-10' };
  CASES['a flat year'] = { days: base(330, () => 3e8), installed: '2026-05-20' };
  CASES['a flat quiet year'] = { days: base(330, () => 1e5), installed: '2026-05-20' };
  for (const k of [2, 6, 10, 15, 25, 40]) CASES[`installed on day ${k} of the quiet start`] = { days: a, installed: at(a, k) };
  CASES['the high point early, then a decline'] = { days: base(330, k => (k < 13 ? 2e5 : 1.5e9 * Math.exp(-k / 60) + 1e6)), installed: '2026-09-01' };
  CASES['no install day'] = { days: a, installed: null };
  // busy days straight after the quiet start, the year's high in the autumn
  CASES['busy days straight after the quiet start'] = { days: base(330, k => (k < 14 ? 2e5 : k < 60 ? 1.2e9 * (1 + 0.3 * Math.sin(k)) : 1e7 + (k / 330) ** 3 * 2e9)), installed: '2026-08-02' };
  // the year's high point straight after the quiet start, under the quiet words
  CASES['the high point straight after the quiet start'] = { days: base(330, k => (k < 14 ? 2e5 : k >= 16 && k <= 20 ? 5e9 : 1e7 + (k / 330) ** 3 * 2e9)), installed: '2026-08-02' };
}
{
  const c = CASES["installed on the high point's own day"].days, S = W.spreadOf(W.seriesOf(c, W.pictureStart(c), null));
  const hi = S.avg.indexOf(Math.max(...S.avg));
  CASES["installed on the high point's own day"].installed = S.shown[hi].date;
  CASES['installed near the high point (a few days before)'].installed = S.shown[hi - 9].date;
}

const X0 = 44, X1 = 1116, TOP = 226, BASE = 528;
const seriesFor = (d: { days: any[]; installed: string | null }) => W.spreadOf(W.seriesOf(d.days, W.pictureStart(d.days), d.installed));
type Box = { x0: number; x1: number; y0: number; y1: number };
const meet = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

for (const c of ['band', 'dots']) for (const [name, d] of Object.entries(CASES)) {
  test(`${c}: ${name}: no mark's line or words meet another mark, the data or the plot's edge`, () => {
    const S = seriesFor(d);
    const r = W.posterMarks({ S, c, x0: X0, x1: X1, top: TOP, base: BASE, tagW: 160, nw: c === 'dots' ? 200 : 150, qw: 110 });
    if (r.words[0]) assert.ok(r.note, 'the high point has its note');
    const marks: [string, Box][] = [];
    if (r.tag) { marks.push(['the tag', r.tag], ['the tag line', r.tag.line]); assert.ok(r.tag.x0 >= X0 - 20 && r.tag.x1 <= X1, 'the tag stays in the plot'); }
    if (r.quiet) marks.push(['the quiet words', r.quiet.words], ['the quiet stem', r.quiet.stem]);
    if (r.note) { marks.push(['the high note', r.note.box]); r.note.leader.forEach((l: Box, i: number) => marks.push([`its leader ${i}`, l])); }
    for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
      if (marks[i][0] === 'the tag' && marks[j][0] === 'the tag line') continue;
      if (r.note && marks[i][0] === 'the high note' && marks[j][0].startsWith('its leader')) continue;
      if (marks[i][0].startsWith('its leader') && marks[j][0].startsWith('its leader')) continue;
      assert.ok(!meet(marks[i][1], marks[j][1]), `${marks[i][0]} and ${marks[j][0]} meet`);
    }
    // the ring (a dot) stands clear of every box but its own leader
    if (r.note) {
      const ring = { x0: r.note.hx - 7, x1: r.note.hx + 7, y0: r.note.hy - 7, y1: r.note.hy + 7 };
      for (const [n, b] of marks) if (!n.startsWith('its leader') && n !== 'the tag line') assert.ok(!meet(ring, b), `the ring meets ${n}`);
      assert.ok(r.note.box.x0 >= X0 && r.note.box.x1 <= X1, 'the note stays in the plot');
      // the leader never crosses the tag's line
      if (r.tag) for (const l of r.note.leader) assert.ok(!(l.x0 < r.tag.x + 0.5 && l.x1 > r.tag.x - 0.5), 'a leader crosses the tag line');
      // the note's words stand clear of the data under them
      const tops = r.g.yAt && S.vals.map((v: number, i: number) => [r.g.xAt(i), r.g.yAt(c === 'dots' ? 0 : Math.max(S.band[i].hi, S.avg[i]))]);
      if (c === 'band') for (const [x, y] of tops) if (x > r.note.box.x0 && x < r.note.box.x1) assert.ok(y > r.note.box.y1, 'the note covers data');
    }
    if (r.quiet && c === 'band')
      S.vals.forEach((_: number, i: number) => { const x = r.g.xAt(i); if (x > r.quiet.words.x0 && x < r.quiet.words.x1)
        assert.ok(r.g.yAt(Math.max(S.band[i].hi, S.avg[i])) > r.quiet.words.y1, 'the quiet words cover data'); });
  });
}

// painted: a leader (a hair-thin wide fill) never runs across the tag's line
function recording() {
  const calls: any[][] = [];
  const ctx: any = new Proxy<any>({}, {
    get: (t, k) => {
      if (k === 'measureText') return (s: any) => ({ width: String(s).length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k in t) return t[k];
      return (...a: any[]) => { calls.push([k as string, ...a, { ...t }]); };
    },
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx, calls };
}
test('the painted Poster line: no leader runs across the tag line, on a full year', () => {
  for (const [name, d] of Object.entries(CASES)) {
    const r = recording();
    W.paintLook(r.ctx, 'line', 0, d.days, d.installed, W.LOOK, null);
    const rects = r.calls.filter(c => c[0] === 'fillRect');
    const line = rects.find(c => c[3] === 1 && c[2] === TOP + 32);
    const stripes = rects.filter(c => c[4] === 1 && c[3] > 1 && c[3] < 400);
    if (!line) continue;
    for (const s of stripes) assert.ok(!(s[1] < line[1] + 1 && s[1] + s[3] > line[1]), `${name}: a leader crosses the tag line`);
  }
});

// a ring with room on its own side of the tag's line keeps its note beside it,
// with its leader, even where a place across the line would need no taller axis
test('the high note stands beside its ring whenever the ring\'s side has room', () => {
  for (const name of ['a full year: installed in August, the high point after it', 'installed on the very first day shown', 'no install day']) {
    const S = seriesFor(CASES[name]);
    const r = W.posterMarks({ S, c: 'band', x0: X0, x1: X1, top: TOP, base: BASE, tagW: 160, nw: 165, qw: 110 });
    assert.ok(r.note && !r.note.apart, `${name}: the note stands across the tag line, away from its ring`);
    assert.ok(Math.abs((r.note.align === 'right' ? r.note.box.x1 : r.note.box.x0) - r.note.hx) <= 14, `${name}: the note is not beside its ring`);
    assert.ok(r.note.leader.length, `${name}: the note has no leader`);
  }
});

// busy days straight after the quiet start: the quiet words are lifted over
// them on a taller stem, and the axis is not raised to keep the words at the foot
test('busy days straight after the quiet start lift the quiet words, not the axis', () => {
  for (const c of ['band', 'dots']) {
    const S = seriesFor(CASES['busy days straight after the quiet start']);
    const r = W.posterMarks({ S, c, x0: X0, x1: X1, top: TOP, base: BASE, tagW: 160, nw: 165, qw: 110 });
    const peak = c === 'dots' ? Math.max(...S.bins.map((b: any) => b.hi)) : Math.max(...S.band.map((b: any) => b.hi), ...S.avg);
    assert.ok(r.axis.top < peak * 1.6, `${c}: the axis rose to ${r.axis.top} for a peak of ${peak}`);
    assert.ok(r.quiet && r.quiet.words.y1 < BASE - 66, `${c}: the quiet words stayed at the foot`);
    assert.equal(r.quiet.stem.y0, r.quiet.words.y1 + 2, `${c}: the stem does not start under the words`);
  }
});

// the year's high point straight after the quiet start: its note still stands
// beside its ring, with its leader, under the quiet words
test('the high point straight after the quiet start keeps its note beside its ring', () => {
  for (const c of ['band', 'dots']) {
    const S = seriesFor(CASES['the high point straight after the quiet start']);
    const r = W.posterMarks({ S, c, x0: X0, x1: X1, top: TOP, base: BASE, tagW: 160, nw: c === 'dots' ? 200 : 150, qw: 110 });
    assert.ok(r.note && !r.note.apart, `${c}: the note stands across the tag line, away from its ring`);
    assert.ok(Math.abs((r.note.align === 'right' ? r.note.box.x1 : r.note.box.x0) - r.note.hx) <= 14, `${c}: the note is not beside its ring`);
  }
});

// the weekly dots: the first block counted back from the last day is often a
// day or two, and a dot for it crowds the next one
test('no weekly dot is the median of fewer than 4 days at the start', () => {
  // first used on a day that leaves the first block counted back one day long
  const late = daysEnding('2026-11-25', 330, k => (k < 98 ? 0 : 1e8 + k * 1e6));
  assert.equal(seriesFor({ days: late, installed: null }).n % 7, 1);
  for (const [name, d] of [...Object.entries(CASES), ['first used in April', { days: late, installed: null }] as [string, any]]) {
    const S = seriesFor(d);
    for (const b of S.bins) assert.ok(b.b - b.a + 1 >= 4, `${name}: a dot for the ${b.b - b.a + 1} days from day ${b.a}`);
  }
});

// the Editorial and Lab pictures, installed on the first day shown: the install
// label stays inside the picture's edges, and Lab's legend keeps clear of it
const textBox = (call: any[]) => {
  const [, str, x, y, st] = call, w = String(str).length * 7;
  const x0 = st.textAlign === 'right' ? x - w : st.textAlign === 'center' ? x - w / 2 : x;
  return { x0, x1: x0 + w, y0: y - 10, y1: y + 2 };
};
test('installed on the first day shown, the install label stays in the picture and clear of the legend', () => {
  const d = CASES['installed on the very first day shown'];
  for (const pick of [1, 2, 3, 4]) {
    const r = recording();
    W.paintLook(r.ctx, 'line', pick, d.days, d.installed, W.LOOK, null);
    const label = r.calls.filter(c => c[0] === 'fillText' && c[1] === 'Facilitator installed').map(textBox);
    assert.equal(label.length, 1, `look ${pick}: the install label is drawn once`);
    assert.ok(label[0].x0 >= 36 && label[0].x1 <= 1164, `look ${pick}: the install label runs past the picture's edge (${label[0].x0} to ${label[0].x1})`);
    if (pick >= 3) {
      const legend = r.calls.find(c => c[0] === 'strokeRect' && c[5].strokeStyle === '#CFC7BB');
      assert.ok(legend, `look ${pick}: no legend drawn`);
      const box = { x0: legend[1], x1: legend[1] + legend[3], y0: legend[2], y1: legend[2] + legend[4] };
      assert.ok(!meet(box, label[0]), `look ${pick}: the legend covers the install label`);
    }
  }
});
