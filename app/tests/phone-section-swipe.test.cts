// A sideways swipe that starts on the row of section names in the phone's open card list turns the
// names over (Doing and Docked, Deferred and Done), as the two arrows beside them do, and never
// shuts the list. A swipe that starts anywhere else on the list shuts it, as before.
// Run the phone's real drawer listeners with event clocks and coordinates. No browser, layout,
// server or live board is involved.
const assert: typeof import("node:assert/strict") = require('node:assert/strict');
const { readFileSync }: typeof import("node:fs") = require('node:fs');
const path: typeof import("node:path") = require('node:path');
const { test }: typeof import("node:test") = require('node:test');
const vm: typeof import("node:vm") = require('node:vm');
const html = readFileSync(process.env.SECTION_SWIPE_SOURCE || path.join(__dirname, '..', 'm.html'), 'utf8');
const start = html.indexOf('{\n  const EDGE = 28;    // how far in from an edge a pull may begin');
const finish = html.indexOf("\n// the list's fades, the board's own:", start);
assert.ok(start > 0 && finish > start, 'drawer listener block is present');
const policyStart = html.indexOf('function menuAvailable(panel){');
const policyEnd = html.indexOf('\nfunction syncMenuAvailability(){', policyStart);
assert.ok(policyStart > 0 && policyEnd > policyStart, 'menu availability policy is present');
const clickStart = html.indexOf('// a tap on the card with the list out');
const clickEnd = html.indexOf('// the two circles at the ends', clickStart);
assert.ok(clickStart > 0 && clickEnd > clickStart, 'card tap listener is present');
// the listener that swallows the click a swipe on the names ends with: absent from the old page,
// whose behaviour the tests below then fail on
const namesStart = html.indexOf('// the click a swipe on the names ends with');
const namesEnd = html.indexOf('// the card held in its place after a send', namesStart);
const namesClick = namesStart > 0 && namesEnd > namesStart ? html.slice(namesStart, namesEnd) : '';

interface Target { closest: (selector: string) => object | null }

function fixture({ open = null, settled = true, width = 300, mouse = false }: { open?: string | null; settled?: boolean; width?: number; mouse?: boolean } = {}) {
  const listeners = new Map<string, PhoneDrawerFlickListener>(), pageListeners = new Map<string, PhoneDrawerFlickListener>(), headListeners: { fn: (e: Record<string, unknown>) => void; capture: unknown }[] = [];
  const paints: { side: string; at: number }[] = [], runs: { side: string; at: number; release?: boolean }[] = [], classes = new Set<string>(), pages: number[] = [];
  const tickets = { dataset: { side: 'left' }, classList: { contains: (c: string) => c === 'drawer-settled' && settled } };
  const settings = { dataset: { side: 'right' } };
  const page = { addEventListener: (type: string, fn: PhoneDrawerFlickListener) => pageListeners.set(type, fn) };
  const cardPane = { getBoundingClientRect: () => ({ left: 30, right: 360, top: 300, bottom: 800 }) };
  let shown = open === 'left' ? tickets : open === 'right' ? settings : null;
  let x = 0, y = 400, target: unknown = null;
  const runMenu = (p: PhoneDrawerFlickMenu, at: number, release?: boolean) => {
    runs.push({ side: p.dataset.side, at, release });
    shown = at ? p : null;
    classes.delete('menudrag');
  };
  const context = vm.createContext({
    tickets, settings, page, cardPane, innerWidth: 390, homeOpen: false,
    performance: { now: () => 10000 },
    document: {
      addEventListener: (type: string, fn: PhoneDrawerFlickListener) => listeners.set(type, fn),
      getElementById: (id: string) => ({ addEventListener: (_type: string, fn: (e: Record<string, unknown>) => void, capture: unknown) => { if (id === 'tikhead') headListeners.push({ fn, capture }); } }),
      body: { classList: { contains: (c: string) => classes.has(c), add: (...names: string[]) => names.forEach(c => classes.add(c)), remove: (...names: string[]) => names.forEach(c => classes.delete(c)) } },
    },
    menuOut: () => shown,
    drawerOpen: () => shown === tickets,
    closeDrawer: () => runMenu(tickets, 0),
    menuTravel: () => width,
    menuSign: (p: PhoneDrawerFlickMenu) => p.dataset.side === 'right' ? -1 : 1,
    pageTicketNames: (side: number) => { pages.push(side); },
    dismissEditor() {}, closeProjects() {}, tracePhone() {}, stopList() {},
    paintMenu: (p: PhoneDrawerFlickMenu, at: number) => paints.push({ side: p.dataset.side, at }),
    runMenu,
  } satisfies PhoneDrawerFlickSandbox);
  vm.runInContext(html.slice(policyStart, policyEnd) + '\n' + html.slice(clickStart, clickEnd) + '\n' + namesClick + '\n' + html.slice(start, finish), context);
  const row: Target = { closest: selector => selector === '#tikhead' ? row : null };
  const elsewhere: Target = { closest: () => null };
  function fire(kind: 'start' | 'move' | 'end' | 'cancel', t: number, px = x, py = y, extra: Record<string, unknown> = {}) {
    x = px; y = py;
    if (Object.hasOwn(extra, 'target')) target = extra.target;
    const type = mouse ? { start: 'mousedown', move: 'mousemove', end: 'mouseup', cancel: 'touchcancel' }[kind]
      : { start: 'touchstart', move: 'touchmove', end: 'touchend', cancel: 'touchcancel' }[kind];
    const point = { clientX: x, clientY: y };
    listeners.get(type)!({ type, timeStamp: t, ...point, button: 0, target,
      touches: kind === 'end' || kind === 'cancel' ? [] : [point],
      changedTouches: [point], ...extra });
  }
  // the click the browser sends to the name under the finger after a mouse drag, through the row's capture listener
  function clickOnName(detail = 1) {
    const event = { type: 'click', detail, stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
    for (const head of headListeners) if (head.capture) head.fn(event);
    return event;
  }
  return { fire, clickOnName, row, elsewhere, page, runs, paints, pages, classes, headListeners, shown: () => shown?.dataset.side || null };
}

// a drag along y = 400: a swipe and the pull a mouse or a finger would make
function swipe(f: ReturnType<typeof fixture>, target: Target, from: number, by: number, { step = 30, ms = 20 }: { step?: number; ms?: number } = {}) {
  let t = 1000, at = from;
  f.fire('start', t, from, 400, { target });
  const sign = Math.sign(by);
  for (let moved = 0; moved < Math.abs(by);) {
    const part = Math.min(step, Math.abs(by) - moved);
    moved += part; at += sign * part; t += ms;
    f.fire('move', t, at, 400);
  }
  f.fire('end', t + 5);
}

for (const mouse of [false, true]) {
  const input = mouse ? 'mouse' : 'touch';

  test(`a ${input} swipe right to left on the names shows Deferred and Done and leaves the list open`, () => {
    const f = fixture({ mouse, open: 'left' });
    swipe(f, f.row, 250, -90);
    assert.deepEqual(f.pages, [1]);
    assert.equal(f.shown(), 'left', 'the list stays open');
    assert.deepEqual(f.runs, [], 'nothing was run to shut it');
    assert.deepEqual(f.paints, [], 'the list was not pulled along');
    assert.equal(f.classes.has('menudrag'), false);
  });

  test(`a ${input} swipe left to right on the names brings back Doing and Docked and leaves the list open`, () => {
    const f = fixture({ mouse, open: 'left' });
    swipe(f, f.row, 60, 90);
    assert.deepEqual(f.pages, [0]);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.paints, []);
  });

  test(`a ${input} swipe right to left anywhere else on the open list still shuts it`, () => {
    const f = fixture({ mouse, open: 'left' });
    swipe(f, f.elsewhere, 250, -90);
    assert.deepEqual(f.pages, [], 'the names were not touched');
    assert.equal(f.shown(), null);
    assert.deepEqual(f.runs, [{ side: 'left', at: 0, release: true }]);
  });

  test(`a ${input} swipe left to right elsewhere on the list does nothing, as before`, () => {
    const f = fixture({ mouse, open: 'left' });
    swipe(f, f.elsewhere, 60, 90);
    assert.deepEqual(f.pages, []);
    assert.equal(f.shown(), 'left');
  });

  test(`a short fast ${input} flick on the names counts as the close flick does`, () => {
    for (const [by, expected] of [[-30, [1]], [30, [0]]] as [number, number[]][]) {
      const f = fixture({ mouse, open: 'left' });
      f.fire('start', 1000, 150, 400, { target: f.row });
      f.fire('move', 1030, 150 + by / 2);
      f.fire('move', 1060, 150 + by);
      f.fire('end', 1070);
      assert.deepEqual(f.pages, expected, `by ${by}`);
      assert.equal(f.shown(), 'left');
      assert.deepEqual(f.runs, []);
    }
  });

  test(`a slow short ${input} drag on the names does not turn them`, () => {
    for (const by of [-30, 30, -100, 100]) {
      const f = fixture({ mouse, open: 'left' });
      f.fire('start', 1000, 150, 400, { target: f.row });
      f.fire('move', 1300, 150 + by / 2);
      f.fire('move', 1900, 150 + by);
      f.fire('end', 1950);
      assert.deepEqual(f.pages, [], `by ${by}`);
      assert.equal(f.shown(), 'left');
      assert.deepEqual(f.runs, []);
    }
  });

  test(`a slow ${input} drag of 36% of the list's travel on the names turns them`, () => {
    const f = fixture({ mouse, open: 'left' });
    f.fire('start', 1000, 200, 400, { target: f.row });
    f.fire('move', 2000, 92);
    f.fire('end', 2200);
    assert.deepEqual(f.pages, [1]);
    assert.equal(f.shown(), 'left');
  });

  test(`a mostly vertical ${input} swipe on the names leaves the names and the list alone`, () => {
    const f = fixture({ mouse, open: 'left' });
    f.fire('start', 1000, 200, 400, { target: f.row });
    f.fire('move', 1010, 204, 380);
    f.fire('move', 1030, 140, 330);
    f.fire('end', 1040);
    assert.deepEqual(f.pages, []);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.paints, []);
  });

  test(`a ${input} tap on the names and a cancelled swipe on them turn nothing`, () => {
    const tap = fixture({ mouse, open: 'left' });
    tap.fire('start', 1000, 200, 400, { target: tap.row });
    tap.fire('end', 1040);
    assert.deepEqual(tap.pages, []);
    assert.deepEqual(tap.runs, []);
    const cancelled = fixture({ mouse, open: 'left' });
    cancelled.fire('start', 1000, 250, 400, { target: cancelled.row });
    cancelled.fire('move', 1040, 200);
    cancelled.fire('cancel', 1050);
    assert.deepEqual(cancelled.pages, []);
    assert.equal(cancelled.shown(), 'left');
  });

  test(`a ${input} swipe on the names before the list has settled shuts it, as before`, () => {
    const f = fixture({ mouse, open: 'left', settled: false });
    swipe(f, f.row, 250, -90);
    assert.deepEqual(f.pages, []);
    assert.equal(f.shown(), null);
  });

  test(`a ${input} swipe on the names the way with nothing further asks for the pair already showing, and never shuts the list`, () => {
    // pageTicketNames does nothing when that pair is already showing (its arrow is off), so the
    // way with nothing further is that same call, and the swipe has no other effect on the list
    const f = fixture({ mouse, open: 'left' });
    swipe(f, f.row, 60, 90);
    swipe(f, f.row, 250, -90);
    swipe(f, f.row, 250, -90);
    swipe(f, f.row, 60, 90);
    swipe(f, f.row, 60, 90);
    assert.deepEqual(f.pages, [0, 1, 1, 0, 0]);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.paints, []);
  });

  test(`a ${input} swipe on the names with the settings out shuts the settings, as before`, () => {
    const f = fixture({ mouse, open: 'right' });
    swipe(f, f.row, 100, 200);
    assert.deepEqual(f.pages, []);
    assert.equal(f.shown(), null);
  });

  test(`a ${input} pull from the left edge still opens the list`, () => {
    const f = fixture({ mouse });
    swipe(f, f.elsewhere, 8, 120);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.pages, []);
  });
}

test('the click a mouse drag on the names ends with picks no name; later clicks and the keyboard do', () => {
  const f = fixture({ mouse: true, open: 'left' });
  assert.equal(f.headListeners.filter(h => h.capture).length, 1, 'the row listens for that click while it is capturing');
  swipe(f, f.row, 250, -90);
  const swallowed = f.clickOnName();
  assert.equal(swallowed.stopped, true, 'the click went no further');
  assert.equal(swallowed.prevented, true);
  const next = f.clickOnName();
  assert.equal(next.stopped, false, 'only that one click');
  swipe(f, f.row, 250, -90);
  assert.equal(f.clickOnName(0).stopped, false, 'a keyboard press is never swallowed');
  f.fire('start', 5000, 250, 400, { target: f.row });
  assert.equal(f.clickOnName().stopped, false, 'a new press clears it');
});

test('a drag on the names that did not count leaves its click alone', () => {
  const f = fixture({ mouse: true, open: 'left' });
  f.fire('start', 1000, 150, 400, { target: f.row });
  f.fire('move', 1300, 160);
  f.fire('move', 1900, 170);
  f.fire('end', 1950);
  assert.equal(f.clickOnName().stopped, false);
});
