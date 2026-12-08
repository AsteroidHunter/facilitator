// Run the phone's real drawer listeners with event clocks and coordinates.
// No browser, layout, server or live board is involved.
const assert: typeof import("node:assert/strict") = require('node:assert/strict');
const { readFileSync }: typeof import("node:fs") = require('node:fs');
const path: typeof import("node:path") = require('node:path');
const { test }: typeof import("node:test") = require('node:test');
const vm: typeof import("node:vm") = require('node:vm');
const html = readFileSync(process.env.DRAWER_FLICK_SOURCE || path.join(__dirname, '..', 'm.html'), 'utf8');
const start = html.indexOf('{\n  const EDGE = 28;    // how far in from an edge a pull may begin');
const finish = html.indexOf("\n// the list's fades, the board's own:", start);
assert.ok(start > 0 && finish > start, 'drawer listener block is present');
const policyStart = html.indexOf('function menuAvailable(panel){');
const policyEnd = html.indexOf('\nfunction syncMenuAvailability(){', policyStart);
assert.ok(policyStart > 0 && policyEnd > policyStart, 'menu availability policy is present');
const clickStart = html.indexOf('// a tap on the card with the list out');
const clickEnd = html.indexOf('// the two circles at the ends', clickStart);
assert.ok(clickStart > 0 && clickEnd > clickStart, 'card tap listener is present');

function fixture({ open = null, width = 300, mouse = false }: { open?: string | null; width?: number; mouse?: boolean } = {}) {
  const listeners = new Map<string, { fn: PhoneDrawerFlickListener; options: { passive?: boolean } }>(), pageListeners = new Map<string, PhoneDrawerFlickListener>(), paints: { side: string; at: number }[] = [], runs: { side: string; at: number; release?: boolean }[] = [], classes = new Set<string>();
  const tickets = { dataset: { side: 'left' } }, settings = { dataset: { side: 'right' } };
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
    performance: { now: () => 10000 }, // delivery time is deliberately unrelated to event time
    document: {
      addEventListener: (type: string, fn: PhoneDrawerFlickListener, options: { passive?: boolean }) => listeners.set(type, { fn, options }),
      body: { classList: { contains: (c: string) => classes.has(c), add: (...names: string[]) => names.forEach(c => classes.add(c)), remove: (...names: string[]) => names.forEach(c => classes.delete(c)) } },
    },
    menuOut: () => shown,
    drawerOpen: () => shown === tickets,
    closeDrawer: () => runMenu(tickets, 0),
    menuTravel: () => width,
    menuSign: p => p.dataset.side === 'right' ? -1 : 1,
    dismissEditor() {}, closeProjects() {}, tracePhone() {}, stopList() {},
    paintMenu: (p: PhoneDrawerFlickMenu, at: number) => paints.push({ side: p.dataset.side, at }),
    runMenu,
  } satisfies PhoneDrawerFlickSandbox);
  vm.runInContext(html.slice(policyStart, policyEnd) + '\n' + html.slice(clickStart, clickEnd) + '\n' + html.slice(start, finish), context);
  function fire(kind: "start" | "move" | "end" | "cancel", t: number, px = x, py = y, extra: Record<string, unknown> = {}) {
    x = px; y = py;
    if (Object.hasOwn(extra, 'target')) target = extra.target;
    const type = mouse ? { start: 'mousedown', move: 'mousemove', end: 'mouseup', cancel: 'touchcancel' }[kind]
      : { start: 'touchstart', move: 'touchmove', end: 'touchend', cancel: 'touchcancel' }[kind];
    const point = { clientX: x, clientY: y };
    listeners.get(type)!.fn({ type, timeStamp: t, ...point, button: 0, target,
      touches: kind === 'end' || kind === 'cancel' ? [] : [point],
      changedTouches: [point], ...extra });
  }
  function click(t: number, extra = {}) {
    pageListeners.get('click')!({ type: 'click', timeStamp: t, target: page,
      preventDefault() {}, stopPropagation() {}, ...extra });
  }
  return { fire, click, page, tickets, cardPane, listeners, paints, runs, classes, shown: () => shown?.dataset.side || null };
}

for (const mouse of [false, true]) {
  for (const closing of [false, true]) {
    test(`a short fast ${mouse ? 'mouse' : 'touch'} flick ${closing ? 'closes' : 'opens'} the list`, () => {
      const f = fixture({ mouse, open: closing ? 'left' : null });
      const x = closing ? 200 : 8, sign = closing ? -1 : 1;
      f.fire('start', 1000, x);
      f.fire('move', 1030, x + sign * 15);
      f.fire('move', 1060, x + sign * 30);
      f.fire('end', 1070);
      assert.equal(f.shown(), closing ? null : 'left');
      assert.deepEqual(f.runs, [{ side: 'left', at: closing ? 0 : 1, release: true }]);
    });
  }
}

for (const closing of [false, true]) {
  test(`a slow short ${closing ? 'closing' : 'opening'} drag snaps back`, () => {
    const f = fixture({ open: closing ? 'left' : null });
    const x = closing ? 200 : 8, sign = closing ? -1 : 1;
    f.fire('start', 1000, x);
    f.fire('move', 1100, x + sign * 10);
    f.fire('move', 1300, x + sign * 30);
    f.fire('end', 1350);
    assert.equal(f.shown(), closing ? 'left' : null);
  });

  test(`a deliberate 36% ${closing ? 'closing' : 'opening'} drag commits below the old halfway mark`, () => {
    const f = fixture({ open: closing ? 'left' : null });
    const x = closing ? 200 : 8, sign = closing ? -1 : 1;
    f.fire('start', 1000, x);
    f.fire('move', 2000, x + sign * 108);
    f.fire('end', 2200);
    assert.equal(f.shown(), closing ? null : 'left');
  });

  test(`a mostly vertical swipe leaves the ${closing ? 'open' : 'closed'} list alone`, () => {
    const f = fixture({ open: closing ? 'left' : null });
    const x = closing ? 200 : 8;
    f.fire('start', 1000, x);
    f.fire('move', 1010, x + 4, 380);
    f.fire('move', 1030, x + 60, 360);
    f.fire('end', 1040);
    assert.equal(f.shown(), closing ? 'left' : null);
    assert.deepEqual(f.paints, []);
    assert.deepEqual(f.runs, []);
  });

  test(`a cancelled ${closing ? 'closing' : 'opening'} flick restores the starting state`, () => {
    const f = fixture({ open: closing ? 'left' : null });
    const x = closing ? 200 : 8, sign = closing ? -1 : 1;
    f.fire('start', 1000, x);
    f.fire('move', 1040, x + sign * 30);
    f.fire('cancel', 1050);
    assert.equal(f.shown(), closing ? 'left' : null);
  });
}

test('a flick held still before release loses its speed', () => {
  const f = fixture();
  f.fire('start', 1000, 8);
  f.fire('move', 1040, 38);
  f.fire('end', 1200);
  assert.equal(f.shown(), null);
});

test('a final flick works after a long slow lead-in', () => {
  const f = fixture();
  f.fire('start', 1000, 8);
  f.fire('move', 1500, 16);
  f.fire('move', 1530, 31);
  f.fire('move', 1560, 61);
  f.fire('end', 1565);
  assert.equal(f.shown(), 'left');
});

test('the last motion delivered on touchend is included', () => {
  const f = fixture();
  f.fire('start', 1000, 8);
  f.fire('move', 1020, 18);
  f.fire('end', 1060, 38);
  assert.equal(f.shown(), 'left');
});

test('a fast reversal follows the release direction rather than earlier travel', () => {
  for (const closing of [false, true]) {
    const f = fixture({ open: closing ? 'left' : null });
    const x = closing ? 300 : 8, sign = closing ? -1 : 1;
    f.fire('start', 1000, x);
    f.fire('move', 1050, x + sign * 180);
    f.fire('move', 1080, x + sign * 150);
    f.fire('end', 1085);
    assert.equal(f.shown(), closing ? 'left' : null);
  }
});

test('tiny fast jitter and a wrong-way flick do not open the list', () => {
  for (const dx of [4, 12, -30]) {
    const f = fixture();
    f.fire('start', 1000, 8);
    f.fire('move', 1010, 8 + dx);
    f.fire('end', 1015);
    assert.equal(f.shown(), null, `dx=${dx}`);
  }
});

test('a fast swipe outside the 28px left edge never claims the drawer', () => {
  const f = fixture();
  f.fire('start', 1000, 29);
  f.fire('move', 1040, 89);
  f.fire('end', 1045);
  assert.deepEqual(f.paints, []);
  assert.deepEqual(f.runs, []);
});

test('the right drawer retains its distance-only halfway release', () => {
  for (const dx of [30, 108, 180]) {
    const f = fixture({ open: 'right' });
    f.fire('start', 1000, 100);
    f.fire('move', 1040, 100 + dx);
    f.fire('end', 1045);
    assert.equal(f.shown(), dx > 150 ? null : 'right');
  }
});

test('no pull opens the settings: on a card with no box the right edge does nothing', () => {
  for (const dx of [30, 108, 180]) {
    const f = fixture();
    f.fire('start', 1000, 385);
    f.fire('move', 1040, 385 - dx);
    f.fire('end', 1045);
    assert.equal(f.shown(), null, `dx=${dx}`);
    assert.deepEqual(f.paints, []);
    assert.deepEqual(f.runs, []);
  }
});

test('the drawer set on the right for the magic box comes in from the right edge, pulled leftwards', () => {
  const f = fixture();
  f.tickets.dataset.side = 'right';
  f.fire('start', 1000, 385);
  f.fire('move', 1030, 370);
  f.fire('move', 1060, 355);
  f.fire('end', 1070);
  assert.deepEqual(f.runs, [{ side: 'right', at: 1, release: true }], 'a short fast flick from the right brought the box');
  const back = fixture();
  back.tickets.dataset.side = 'right';
  back.fire('start', 1000, 385);
  back.fire('move', 1030, 400);
  back.fire('end', 1035);
  assert.deepEqual(back.runs.map(r => r.at), [0], 'a rightward flick from the right edge left it shut');
});

test('same-time events cannot supply infinite flick velocity', () => {
  const f = fixture();
  f.fire('start', 1000, 8);
  f.fire('move', 1000, 38);
  f.fire('end', 1000);
  assert.equal(f.shown(), null);
});

test('all drawer touch and mouse listeners remain passive', () => {
  const f = fixture();
  assert.equal(f.listeners.size, 7);
  for (const [type, listener] of f.listeners) assert.equal(listener.options.passive, true, type);
});

test('the flick needs both 18px of recent travel and 0.4px/ms', () => {
  for (const [dx, ms, expected] of [[18, 45, 'left'], [17, 40, null], [18, 46, null]] as [number, number, string | null][]) {
    const f = fixture();
    f.fire('start', 1000, 8);
    f.fire('move', 1000 + ms, 8 + dx);
    f.fire('end', 1000 + ms);
    assert.equal(f.shown(), expected, `${dx}px over ${ms}ms`);
  }
});

test('a sparse slow move does not turn into a flick at the window boundary', () => {
  const f = fixture();
  f.fire('start', 1000, 8);
  f.fire('move', 1500, 98); // 30% distance, 0.18px/ms
  f.fire('end', 1505);
  assert.equal(f.shown(), null);
});

for (const mouse of [false, true]) {
  const input = mouse ? 'mouse' : 'touch';
  const cardStart = (f: ReturnType<typeof fixture>, t = 1000, x = 200, y = 500) => f.fire('start', t, x, y, { target: f.page });

  test(`an upward ${input} flick on the visible card closes the left drawer`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1030, 200, 485);
    f.fire('move', 1060, 200, 470);
    assert.equal(f.shown(), 'left', 'the card flick acts at release');
    f.fire('end', 1070);
    assert.equal(f.shown(), null);
    assert.deepEqual(f.runs, [{ side: 'left', at: 0, release: true }]);
    assert.deepEqual(f.paints, [], 'vertical motion must not pull the drawer sideways');
  });

  test(`a slow upward ${input} card drag and its click leave the drawer open`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1300, 200, 440);
    f.fire('move', 1800, 200, 320);
    f.fire('end', 1810);
    f.click(1811);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.paints, []);
    cardStart(f, 2000);
    f.fire('end', 2040);
    f.click(2041);
    assert.equal(f.shown(), null, 'a subsequent fresh tap must still close the drawer');
  });

  test(`a ${input} tap on the card still closes the drawer`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('end', 1040);
    assert.equal(f.shown(), 'left');
    f.click(1041);
    assert.equal(f.shown(), null);
    assert.equal(f.runs.length, 1);
  });

  test(`an upward ${input} card flick does nothing with the drawer closed`, () => {
    const f = fixture({ mouse });
    cardStart(f);
    f.fire('move', 1030, 200, 470);
    f.fire('end', 1040);
    f.click(1041);
    assert.equal(f.shown(), null);
    assert.deepEqual(f.paints, []);
    assert.deepEqual(f.runs, []);
  });

  test(`a downward ${input} card flick and its click do not close the drawer`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1040, 200, 540);
    f.fire('end', 1045);
    f.click(1046);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.paints, []);
  });

  test(`the upward ${input} card flick requires 18px and 0.4px/ms`, () => {
    for (const [distance, ms, expected] of [[18, 45, null], [17, 40, 'left'], [18, 46, 'left']] as [number, number, string | null][]) {
      const f = fixture({ mouse, open: 'left' });
      cardStart(f);
      f.fire('move', 1000 + ms, 200, 500 - distance);
      f.fire('end', 1000 + ms);
      assert.equal(f.shown(), expected, `${distance}px over ${ms}ms`);
      f.click(1001 + ms);
      assert.equal(f.shown(), expected, 'a drag-generated click must not bypass the threshold');
    }
  });

  test(`a ${input} card flick held still before release loses its speed`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1040, 200, 470);
    f.fire('end', 1200);
    f.click(1201);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
  });

  test(`an upward ${input} card flick uses recent motion after a slow lead-in`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1500, 200, 492);
    f.fire('move', 1530, 200, 477);
    f.fire('move', 1560, 200, 447);
    f.fire('end', 1565);
    assert.equal(f.shown(), null);
  });

  test(`a sparse slow ${input} card move cannot become a recent flick`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1500, 200, 410);
    f.fire('end', 1505);
    f.click(1506);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
  });

  test(`the upward ${input} card flick includes movement delivered on release`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1020, 200, 490);
    f.fire('end', 1060, 200, 470);
    assert.equal(f.shown(), null);
  });

  test(`a fast ${input} card reversal follows the release direction`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1050, 200, 440);
    f.fire('move', 1080, 200, 470);
    f.fire('end', 1085);
    f.click(1086);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
  });

  test(`same-time ${input} card events cannot supply infinite flick velocity`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1000, 200, 470);
    f.fire('end', 1000);
    f.click(1001);
    assert.equal(f.shown(), 'left');
    assert.deepEqual(f.runs, []);
  });

  test(`upward ${input} gestures outside the card or on tickets and controls are ignored`, () => {
    for (const [name, x, y, target] of [
      ['above', 200, 299, 'page'], ['below', 200, 801, 'page'],
      ['left', 29, 500, 'page'], ['right', 361, 500, 'page'],
      ['ticket', 200, 500, 'tickets'], ['control', 200, 500, 'control'],
    ] as [string, number, number, "page" | "tickets" | "control"][]) {
      const f = fixture({ mouse, open: 'left' });
      f.fire('start', 1000, x, y, { target: target === 'control' ? {} : f[target] });
      f.fire('move', 1040, x, y - 30);
      f.fire('end', 1045);
      assert.equal(f.shown(), 'left', name);
      assert.deepEqual(f.runs, [], name);
      assert.deepEqual(f.paints, [], name);
    }
  });

  test(`an upward ${input} gesture on the card does not close the right drawer`, () => {
    const f = fixture({ mouse, open: 'right' });
    cardStart(f);
    f.fire('move', 1040, 200, 470);
    f.fire('end', 1045);
    assert.equal(f.shown(), 'right');
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.paints, []);
  });

  test(`a sideways ${input} flick starting on the card still closes the left drawer`, () => {
    const f = fixture({ mouse, open: 'left' });
    cardStart(f);
    f.fire('move', 1040, 170, 500);
    f.fire('end', 1045);
    assert.equal(f.shown(), null);
    assert.deepEqual(f.runs, [{ side: 'left', at: 0, release: true }]);
    assert.ok(f.paints.length > 0);
  });
}

test('cancelling an upward touch card flick and its click leave the drawer open', () => {
  const f = fixture({ open: 'left' });
  f.fire('start', 1000, 200, 500, { target: f.page });
  f.fire('move', 1040, 200, 470);
  f.fire('cancel', 1045);
  f.click(1046);
  assert.equal(f.shown(), 'left');
  assert.deepEqual(f.runs, []);
  assert.deepEqual(f.paints, []);
});

test('compatibility mouse events after a slow touch drag cannot restore tap dismissal', () => {
  const f = fixture({ open: 'left' });
  f.fire('start', 1000, 200, 500, { target: f.page });
  f.fire('move', 1300, 200, 470);
  f.fire('end', 1310);
  for (const [type, timeStamp] of [['mousedown', 1320], ['mouseup', 1330]] as [string, number][]) {
    f.listeners.get(type)!.fn({ type, timeStamp, target: f.page, button: 0, clientX: 200, clientY: 470 });
  }
  f.click(1331);
  assert.equal(f.shown(), 'left');
  assert.deepEqual(f.runs, []);
});

// Two fingers, each with its own identifier, as the phone gives them: a thumb
// pulling the list from the left edge and another finger landing on the card,
// or on the typing row, while it does. The second finger used to start the
// pull over with no menu, so the pull's moves and its release threw, and the
// list stood part way out with the card taking no touch (Nov 20, 8:38 PM).
function twoFingers(f: ReturnType<typeof fixture>) {
  const at = (id: number, x: number, y: number) => ({ identifier: id, clientX: x, clientY: y });
  const send = (type: string, t: number, touches: object[], changed: object[], target: unknown = null) =>
    f.listeners.get(type)!.fn({ type, timeStamp: t, target, touches, changedTouches: changed });
  return { at, send };
}

for (const [name, second] of [['the card', null], ['the typing row', { closest: (s: string) => s === '.bottombar' ? {} : null }]] as [string, unknown][]) {
  test(`a second finger on ${name} during a pull leaves the pull to the first finger`, () => {
    const f = fixture();
    const { at, send } = twoFingers(f);
    send('touchstart', 1000, [at(0, 8, 400)], [at(0, 8, 400)]);
    send('touchmove', 1030, [at(0, 20, 401)], [at(0, 20, 401)]);
    send('touchmove', 1060, [at(0, 34, 402)], [at(0, 34, 402)]);
    assert.ok(f.paints.length > 0, 'the pull brought the list part way out');
    const painted = f.paints.length;
    send('touchstart', 1100, [at(0, 34, 402), at(1, 200, 520)], [at(1, 200, 520)], second);
    send('touchmove', 1130, [at(0, 35, 402), at(1, 200, 480)], [at(1, 200, 480)]);
    send('touchmove', 1160, [at(0, 36, 402), at(1, 200, 440)], [at(1, 200, 440)]);
    send('touchend', 1190, [at(0, 36, 402)], [at(1, 200, 440)]);
    assert.deepEqual(f.runs, [], 'the second finger lifting does not end the first finger\'s pull');
    assert.ok(f.paints.slice(painted).every(p => p.side === 'left' && p.at < 0.2), 'the list follows the first finger only');
    send('touchend', 1400, [], [at(0, 36, 402)]);
    assert.deepEqual(f.runs, [{ side: 'left', at: 0, release: true }], 'the short pull settles shut when its finger lifts');
    assert.equal(f.shown(), null);
    assert.ok(!f.classes.has('menudrag'), 'nothing is left marking a pull under way');
  });
}

test('a pull ends when its own finger lifts, though another stays down', () => {
  const f = fixture();
  const { at, send } = twoFingers(f);
  send('touchstart', 1000, [at(4, 8, 400)], [at(4, 8, 400)]);
  send('touchmove', 1100, [at(4, 60, 401)], [at(4, 60, 401)]);
  send('touchmove', 1300, [at(4, 160, 402)], [at(4, 160, 402)]);
  send('touchstart', 1350, [at(4, 160, 402), at(7, 250, 600)], [at(7, 250, 600)]);
  send('touchend', 1500, [at(7, 250, 600)], [at(4, 160, 402)]);
  assert.deepEqual(f.runs, [{ side: 'left', at: 1, release: true }], 'a pull past its commit opens the list');
  const painted = f.paints.length;
  send('touchmove', 1530, [at(7, 250, 560)], [at(7, 250, 560)]);
  send('touchend', 1560, [], [at(7, 250, 560)]);
  assert.equal(f.paints.length, painted, 'the finger left behind moves nothing');
  assert.equal(f.runs.length, 1);
  assert.equal(f.shown(), 'left');
});

test('both fingers lifting together end the pull where its own finger lifted', () => {
  const f = fixture();
  const { at, send } = twoFingers(f);
  send('touchstart', 1000, [at(4, 8, 400)], [at(4, 8, 400)]);
  send('touchmove', 1100, [at(4, 60, 401)], [at(4, 60, 401)]);
  send('touchmove', 1300, [at(4, 160, 402)], [at(4, 160, 402)]);
  send('touchstart', 1350, [at(4, 160, 402), at(7, 20, 600)], [at(7, 20, 600)]);
  send('touchend', 1500, [], [at(7, 20, 600), at(4, 160, 402)]);
  assert.ok(f.paints.every(p => p.at > 0.1), 'the other finger\'s place is never painted as the pull\'s');
  assert.deepEqual(f.runs, [{ side: 'left', at: 1, release: true }], 'a pull past its commit opens the list');
});

test('a second finger\'s tap that shuts the list leaves the first finger no pull to drag it back', () => {
  const f = fixture({ open: 'left' });
  const { at, send } = twoFingers(f);
  send('touchstart', 1000, [at(2, 200, 400)], [at(2, 200, 400)]);
  send('touchstart', 1050, [at(2, 200, 400), at(5, 120, 500)], [at(5, 120, 500)], f.page);
  send('touchend', 1100, [at(2, 200, 400)], [at(5, 120, 500)], f.page);
  f.click(1110);
  assert.equal(f.shown(), null, 'the tap on the card shut the list');
  send('touchmove', 1300, [at(2, 240, 401)], [at(2, 240, 401)]);
  send('touchend', 1400, [], [at(2, 240, 401)]);
  assert.deepEqual(f.paints, [], 'the shut list is not painted out again under the first finger');
  assert.equal(f.shown(), null);
  assert.ok(!f.classes.has('menudrag'));
});
