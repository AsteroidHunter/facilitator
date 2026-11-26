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
      return (...a: any[]) => { calls.push([k as string, ...a]); };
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
