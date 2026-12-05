// The actual narrow-view controller (the retained frame, and its let-go), exercised without a browser. These
// checks establish routing and state ownership, not rendered pixels.
const assert: typeof import("node:assert/strict") = require('node:assert/strict');
const { test }: typeof import("node:test") = require('node:test');
const fs: typeof import("node:fs") = require('node:fs');
const path: typeof import("node:path") = require('node:path');
const vm: typeof import("node:vm") = require('node:vm');
const ROOT = process.env.MAC_PHONE_SOURCE_ROOT || path.join(__dirname, '..');
// how long the board is back on show before the phone page is let go (the controller's two minutes)
const DROP_MS = 120000;
// extra globals the controller's own script may find, as a page has them (Event, when a test wants it)
function api(extra: Record<string, unknown> = {}) {
  const scope = vm.createContext({ ...extra });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'mac-phone-view.js'), 'utf8'), scope);
  return scope.MacPhoneView;
}
function node(tag: string) {
  const handlers: Record<string, ((value: object) => void)[]> = {}, attrs: Record<string, string> = {}, classes = new Set<string>();
  const el: MacPhoneViewNode = { tagName: tag.toUpperCase(), hidden: false, inert: false, dataset: {}, children: [],
    append(...items) { for (const item of items) item.parent = this; this.children.push(...items); },
    appendChild(item) { item.parent = this; this.children.push(item); return item; },
    remove() { const i = this.parent ? this.parent.children.indexOf(this) : -1; if (i >= 0) this.parent!.children.splice(i, 1); this.parent = undefined; this.removed = true; },
    setAttribute(k, v) { attrs[k] = String(v); },
    hasAttribute(k) { return k === 'data-phone-inert' ? 'phoneInert' in this.dataset : k in attrs; },
    addEventListener(k, fn) { (handlers[k] ||= []).push(fn); },
    fire(k, value = {}) { for (const fn of handlers[k] || []) fn(value); },
    classList: { toggle(k, on) { if (on) classes.add(k); else classes.delete(k); }, contains: k => classes.has(k) },
  };
  return el;
}
function adapter(state: MacPhoneViewState): MacPhoneViewAdapter {
  return { state: structuredClone(state), held: false, available: true, captures: 0, restores: 0,
    capture() { this.captures++; return structuredClone(this.state); },
    restore(value) { this.restores++; this.state = structuredClone(value); },
    ready() { return this.available; }, busy() { return this.held; },
    focus(value) { this.focused = structuredClone(value); },
  };
}
function fixture(state: MacPhoneViewState = { project: 'one', id: 'a', drafts: { a: { value: 'unsent', start: 2, end: 4 } } }, events?: string[], extra: Record<string, unknown> = {}) {
  const body = node('body'), doc = node('document');
  const tasks: { token: object; fn: () => void; ms: number }[] = [];
  const source: MacPhoneViewSource = { location: { origin: 'http://127.0.0.1:12345' }, focus() { this.focusCount = (this.focusCount || 0) + 1; } };
  const win: MacPhoneViewWindow = { document: doc, location: { origin: source.location.origin }, focus() {},
    setTimeout(fn, ms = 0) { const token = {}; tasks.push({ token, fn, ms }); return token; },
    clearTimeout(token) { const i = tasks.findIndex(t => t.token === token); if (i >= 0) tasks.splice(i, 1); },
  };
  // a page that has Event and windows that take events: each window says which event it was handed, and who was inactive then
  if (events) {
    win.dispatchEvent = event => { events.push('board:' + event.type + ':' + win.macPhoneInactive); return true; };
    source.dispatchEvent = event => { events.push('phone:' + event.type + ':' + source.macPhoneInactive); return true; };
  }
  doc.body = body;
  doc.createElement = tag => { const el = node(tag); if (tag === 'iframe') el.contentWindow = source; return el; };
  const stage = node('main'), alreadyInert = node('aside'); alreadyInert.inert = true;
  body.append(stage, alreadyInert);
  const desktop = adapter(state), phone = adapter({ project: 'old', id: 'old', drafts: {} });
  let changes = 0;
  const host = api(events ? { Event: class { type: string; constructor(type: string) { this.type = type; } } } : {}).createHost({ window: win, adapter: desktop, changed() { changes++; }, ...extra });
  return { host, desktop, phone, source, win, doc, body, stage, alreadyInert,
    frame: () => body.children.find(e => e.tagName === 'IFRAME'),
    status: () => body.children.find(e => e.id === 'phoneviewstatus'),
    back: () => body.children.find(e => e.id === 'phoneviewreturn'),
    changes: () => changes,
    connect() { return host.connect(source, phone); },
    // runs the host's short timers (its 120 ms retry) and leaves the wait before the page is let go (drop) alone
    advance() { const pending = tasks.filter(t => t.fn.name !== 'drop'); for (const t of pending) tasks.splice(tasks.indexOf(t), 1); for (const t of pending) t.fn(); },
    // time passing: runs every timer that falls due within ms
    elapse(ms: number) {
      let left = ms;
      for (;;) {
        const due = tasks.filter(t => t.ms <= left).sort((a, b) => a.ms - b.ms)[0];
        if (!due) break;
        tasks.splice(tasks.indexOf(due), 1); left -= due.ms;
        for (const t of tasks) t.ms -= due.ms;
        due.fn();
      }
      for (const t of tasks) t.ms -= left;
    },
    // how many waits before the page is let go are running
    waiting: () => tasks.filter(t => t.fn.name === 'drop').length,
  };
}

test('portrait entry and exit keep their hysteresis thresholds, width and aspect', () => {
  const { portrait } = api();
  assert.equal(portrait(1000, 1260, 1000, false), false);
  assert.equal(portrait(1000, 1261, 1000, false), true);
  assert.equal(portrait(1000, 1141, 1000, true), true);
  assert.equal(portrait(1000, 1140, 1000, true), false);
  assert.equal(portrait(459, 300, 1000, false), true);
  assert.equal(portrait(460, 300, 1000, false), false);
  assert.equal(portrait(539, 300, 1000, true), true);
  assert.equal(portrait(540, 300, 1000, true), false);
  const first = portrait(500, 300, 1000, false);
  assert.equal(portrait(500, 300, 1000, first), first);
  assert.equal(portrait(1440, 900, 1000, false), false);
});

test('landscape never mounts a phone or rewrites desktop state', () => {
  const f = fixture(), before = structuredClone(f.desktop.state);
  f.host.request(false); f.host.refresh(); f.advance();
  assert.equal(f.frame(), undefined);
  assert.deepEqual(f.desktop.state, before);
  assert.equal(f.desktop.restores, 0);
  assert.equal(f.stage.inert, false);
  assert.equal(f.alreadyInert.inert, true);
  assert.equal(f.changes(), 0);
});

test('portrait loads the real phone page once and retains both documents across resizes', () => {
  const f = fixture();
  f.host.request(true);
  const frame = f.frame()!;
  assert.equal(frame.src, '/m?mac=1');
  assert.equal(frame.hidden, true, 'old view remains usable while loading');
  assert.equal(f.host.active(), false);
  assert.equal(f.connect(), true);
  assert.equal(f.host.active(), true);
  assert.equal(frame.hidden, false);
  assert.equal(f.stage.inert, true);
  assert.equal(f.win.macPhoneInactive, true);
  assert.equal(f.source.macPhoneInactive, false);
  f.host.request(false);
  assert.equal(f.host.active(), false);
  assert.equal(f.stage.inert, false);
  assert.equal(f.alreadyInert.inert, true, 'preexisting inert state survives');
  assert.equal(f.win.macPhoneInactive, false);
  assert.equal(f.source.macPhoneInactive, true);
  f.host.request(true);
  assert.equal(f.frame(), frame);
  assert.equal(f.body.children.filter(e => e.tagName === 'IFRAME').length, 1);
});

test('each switch tells both pages by a "macphoneview" event, once their own flags are set, so their clocks stop or start', () => {
  const events: string[] = [];
  const f = fixture(undefined, events);
  f.host.request(true); f.connect();
  assert.deepEqual(events, ['board:macphoneview:true', 'phone:macphoneview:false'], 'the Mac page is the one off and the phone page the one on show');
  events.length = 0;
  f.host.request(false);
  assert.deepEqual(events, ['board:macphoneview:false', 'phone:macphoneview:true']);
  events.length = 0;
  f.host.request(true);
  assert.deepEqual(events, ['board:macphoneview:true', 'phone:macphoneview:false']);
});

test('a page with no Event, or a window that takes no event, switches as before', () => {
  // the fixture's windows have no dispatchEvent and its script has no Event: nothing throws and the flags are still set
  const f = fixture();
  f.host.request(true); f.connect();
  assert.equal(f.win.macPhoneInactive, true);
  assert.equal(f.source.macPhoneInactive, false);
  // an Event but windows that cannot take one
  const events: string[] = [];
  const g = fixture(undefined, events);
  delete g.win.dispatchEvent; delete g.source.dispatchEvent;
  g.host.request(true); g.connect();
  assert.equal(g.host.active(), true);
  assert.deepEqual(events, []);
});

test('both directions retain project, selected card, all drafts, carets and Home', () => {
  const state = { project: 'one', id: 'a', home: false, browsing: true, view: 'deferred',
    drafts: { a: { value: '**half written**\n- more', start: 3, end: 8, dir: 'backward' },
      b: { value: 'another project draft', start: 0, end: 0 } } };
  const f = fixture(state);
  f.host.request(true); f.connect();
  assert.deepEqual(f.phone.state, state);
  assert.deepEqual(f.phone.focused, state);
  f.phone.state.project = 'two'; f.phone.state.id = 'b'; f.phone.state.home = true;
  f.phone.state.drafts.a.value += '\nphone edits';
  const back = structuredClone(f.phone.state);
  f.host.request(false);
  assert.deepEqual(f.desktop.state, back);
  assert.deepEqual(f.desktop.focused, back);
  f.host.request(true);
  assert.deepEqual(f.phone.state, back, 'a later switch cannot resurrect stale drafts');
});

test('resize during load transfers the latest input only when the destination is ready', () => {
  const f = fixture();
  f.host.request(true); f.desktop.state.drafts.a.value = 'typed while loading';
  f.phone.available = false; f.connect();
  assert.equal(f.host.active(), false);
  assert.equal(f.phone.restores, 0);
  f.desktop.state.drafts.a.value += ' and waiting';
  f.phone.available = true; f.advance();
  assert.equal(f.host.active(), true);
  assert.equal(f.phone.state.drafts.a.value, 'typed while loading and waiting');
});

test('resize back before frame readiness cancels the pending switch', () => {
  const f = fixture();
  f.host.request(true); f.host.request(false); f.connect(); f.advance();
  assert.equal(f.host.active(), false);
  assert.equal(f.phone.restores, 0);
  assert.equal(f.desktop.restores, 0);
});

test('an upload or send retains its draft until settled and can cancel the resize', () => {
  const f = fixture(); f.desktop.held = true;
  f.host.request(true); f.connect(); f.advance();
  assert.equal(f.host.active(), false);
  assert.match(f.status()!.textContent!, /attachments or sends/);
  f.desktop.state.drafts.a.value = '/uploads/abc/file.png\n\nretained draft';
  f.desktop.held = false; f.advance();
  assert.equal(f.phone.state.drafts.a.value, f.desktop.state.drafts.a.value);
  assert.equal(f.host.active(), true);
  f.phone.held = true; f.host.request(false);
  assert.equal(f.host.active(), true);
  f.host.request(true); f.phone.held = false; f.advance();
  assert.equal(f.host.active(), true, 'superseded wide request must stay canceled');
});

test('composition is never split by a handoff', () => {
  const f = fixture(); f.doc.fire('compositionstart');
  f.host.request(true); f.connect();
  assert.equal(f.host.active(), false);
  f.desktop.state.drafts.a.value = '日本語';
  f.doc.fire('compositionend'); f.advance();
  assert.equal(f.host.active(), true);
  assert.equal(f.phone.state.drafts.a.value, '日本語');
});

test('preparing uploaded attachment text occurs before the transferred snapshot', () => {
  const f = fixture();
  f.desktop.prepare = () => { f.desktop.state.drafts.a.value = '/uploads/a/photo.png\n\ncaption'; };
  f.host.request(true); f.connect();
  assert.equal(f.phone.state.drafts.a.value, '/uploads/a/photo.png\n\ncaption');
});

test('the phone view has no Mac section in its settings and no button into the Mac board', () => {
  const f = fixture(); f.host.request(true); f.connect();
  assert.equal(f.host.openMac, undefined);
  assert.equal(f.back(), undefined);
  assert.equal(f.host.active(), true);
  const phone = fs.readFileSync(path.join(ROOT, 'm.html'), 'utf8');
  assert.doesNotMatch(phone, /Open Mac board|Reply chime|macchime|dataset\.section = "mac"/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /phoneviewreturn/);
});

test('only the owned same-origin frame may connect an adapter', () => {
  const f = fixture(); f.host.request(true);
  assert.equal(f.host.connect({ location: { origin: f.win.location.origin } }, f.phone), false);
  f.source.location.origin = 'https://other.example';
  assert.equal(f.connect(), false);
  assert.equal(f.host.active(), false);
});

test('frame load failure keeps the Mac and its drafts accessible', () => {
  const f = fixture(); f.host.request(true); f.frame()!.fire('load');
  assert.equal(f.host.active(), false);
  assert.equal(f.stage.inert, false);
  assert.equal(f.desktop.state.drafts.a.value, 'unsent');
  assert.equal(f.status()!.textContent!, 'Phone view could not load. Reload to try again.');
});

test('a phone document closing recovers its current drafts into the Mac', () => {
  const f = fixture(); f.host.request(true); f.connect();
  f.phone.state.drafts.a.value = 'last unsent phone words';
  f.host.lost(f.source);
  assert.equal(f.host.active(), false);
  assert.equal(f.desktop.state.drafts.a.value, 'last unsent phone words');
  assert.equal(f.stage.inert, false);
});

test('a phone page reloading itself onto new code keeps the view up and is handed its words back', () => {
  const f = fixture(); f.host.request(true); f.connect();
  f.phone.state.drafts.a.value = 'typed before the reload';
  f.host.lost(f.source, true);
  assert.equal(f.frame()!.hidden, false, 'the Mac board came up while the view reloaded');
  assert.equal(f.stage.inert, true);
  assert.equal(f.status()!.hidden, true, 'the view said it had closed');
  assert.equal(f.desktop.state.drafts.a.value, 'typed before the reload', 'the words were not kept while it reloaded');
  // the page that loads connects, and takes the words once it has read the board,
  // with no word from the view while it waits
  const again = adapter({ project: 'old', id: 'old', drafts: {} });
  again.available = false;
  assert.equal(f.host.connect(f.source, again), true);
  f.advance();
  assert.equal(f.status()!.hidden, true, 'the view spoke while its page reloaded');
  assert.equal(f.host.active(), false);
  again.available = true; f.advance();
  assert.equal(f.host.active(), true);
  assert.equal(again.state.drafts.a.value, 'typed before the reload');
  assert.equal(f.frame()!.hidden, false);
});

test('a phone page that reloads itself and does not come back gives the Mac back', () => {
  const f = fixture(); f.host.request(true); f.connect();
  f.phone.state.drafts.a.value = 'kept on the Mac';
  f.host.lost(f.source, true);
  f.frame()!.fire('load');
  assert.equal(f.frame()!.hidden, true);
  assert.equal(f.stage.inert, false);
  assert.equal(f.desktop.state.drafts.a.value, 'kept on the Mac');
  assert.equal(f.status()!.textContent!, 'Phone view could not load. Reload to try again.');
  // and turned off while it reloads, the view gives the Mac back at once
  const g = fixture(); g.host.request(true); g.connect();
  g.host.lost(g.source, true);
  g.host.request(false);
  assert.equal(g.frame()!.hidden, true);
  assert.equal(g.stage.inert, false);
});

test('draft helpers preserve empty drafts, shelved cards, source text and caret direction', () => {
  const a = api();
  const els = { one: { ta: { value: '', selectionStart: 0, selectionEnd: 0, selectionDirection: 'none' } },
    two: { ta: { value: '**source**', selectionStart: 2, selectionEnd: 5, selectionDirection: 'backward' },
      field: { focused: () => true }, replyview: { scrollTop: 41 } } };
  const drafts = a.readDrafts(els, { unmounted: { value: 'kept', start: 1, end: 1 }, one: { value: 'stale' } });
  assert.equal(drafts.one.value, '');
  assert.equal(drafts.unmounted.value, 'kept');
  assert.equal(drafts.two.focus, true);
  const out: MacPhoneViewDraftCard = { ta: { setSelectionRange(...args) { this.selection = args; } }, replyview: {}, tick() { this.ticked = true; } };
  a.writeDraft(out, drafts.two);
  assert.equal(out.ta.value, '**source**');
  assert.deepEqual(out.ta.selection, [2, 5, 'backward']);
  assert.equal(out.replyview.scrollTop, 41);
  assert.equal(out.ticked, true);
});

test('the imitation portrait renderer is gone and both pages load the single handoff module', () => {
  const desktop = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const phone = fs.readFileSync(path.join(ROOT, 'm.html'), 'utf8');
  assert.ok(!/respdrawerbtn|respscrim|resp-drawer-open|respDrawerBtn|setRespDrawer|data-resp-mode="portrait"/.test(desktop), "old portrait renderer remains");
  assert.ok(desktop.includes('src="/mac-phone-view.js"'));
  assert.ok(phone.includes("parent.MacPhoneView"));
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'mac-phone-view.js'), 'utf8'), /--accent|#432bff|id="dock"|id="tikbtn"/i);
});

test('a destination render failure keeps the source usable and retries its latest draft', () => {
  const f = fixture(), restore = f.phone.restore;
  f.phone.restore = () => { throw Error('draw failed'); };
  f.host.request(true); f.connect();
  assert.equal(f.host.active(), false);
  assert.equal(f.stage.inert, false);
  f.desktop.state.drafts.a.value = 'still typing';
  f.phone.restore = restore; f.advance();
  assert.equal(f.host.active(), true);
  assert.equal(f.phone.state.drafts.a.value, 'still typing');
});

test('an owned frame navigating cross-origin is refused without throwing', () => {
  const f = fixture(); f.host.request(true);
  Object.defineProperty(f.source, 'location', { get() { throw Error('blocked origin'); } });
  assert.equal(f.connect(), false);
  assert.equal(f.host.active(), false);
});

// the phone page is let go two minutes after the board is back on show: a narrow
// view that is left stops holding the whole phone document and its upkeep
// the board's live line as the view sees it: a relay for the phone page, and how often it was stopped
function fakeLine() {
  const relays: { stops: number; stop(): void }[] = [];
  return { relays, relay() { const r = { stops: 0, stop() { this.stops++; } }; relays.push(r); return r; } };
}
// narrow, then wide again: the board is back on show and the wait begins
function narrowThenWide(f: ReturnType<typeof fixture>) {
  f.host.request(true); f.connect(); f.host.request(false);
}

test('the phone page stays through the wait and is let go at its end: frame gone, page refused, nothing said', () => {
  const f = fixture(); narrowThenWide(f);
  const frame = f.frame()!;
  assert.equal(f.host.active(), false);
  f.elapse(DROP_MS - 1);
  assert.equal(f.frame(), frame, 'nothing is removed before the two minutes');
  assert.equal(f.host.accepts(f.source), true);
  f.elapse(1);
  assert.equal(f.frame(), undefined, 'the frame leaves the body');
  assert.equal(frame.removed, true);
  assert.equal(f.host.accepts(f.source), false);
  assert.equal(f.host.connect(f.source, f.phone), false, 'the let-go page cannot connect again');
  assert.equal(f.status()!.textContent, '');
  assert.equal(f.status()!.hidden, true);
  assert.equal(f.waiting(), 0, 'no timer is left running');
});

test('the wait is two minutes, and only the host\'s own option changes it', () => {
  // the shipped value: not a second sooner than two minutes after the board is back on show
  const f = fixture(); narrowThenWide(f);
  f.elapse(119999);
  assert.ok(f.frame());
  f.elapse(1);
  assert.equal(f.frame(), undefined);
  // the option the checks and the proof shorten it by
  const g = fixture(undefined, undefined, { dropMs: 3000 }); narrowThenWide(g);
  g.elapse(2999);
  assert.ok(g.frame());
  g.elapse(1);
  assert.equal(g.frame(), undefined);
});

test('the let-go page closing itself afterwards changes nothing and says nothing', () => {
  const f = fixture(); narrowThenWide(f);
  f.elapse(DROP_MS);
  const restores = f.desktop.restores, state = structuredClone(f.desktop.state);
  f.host.lost(f.source, false);
  f.host.lost(f.source, true);
  assert.equal(f.status()!.textContent, '', 'the pagehide of a removed page does not say it closed');
  assert.equal(f.desktop.restores, restores);
  assert.deepEqual(f.desktop.state, state);
  assert.equal(f.host.active(), false);
  assert.equal(f.stage.inert, false);
  f.advance(); f.elapse(DROP_MS);
  assert.equal(f.status()!.textContent, '');
  assert.equal(f.frame(), undefined);
});

test('the removed frame\'s own load and error say nothing', () => {
  const f = fixture(); f.host.request(true);
  const frame = f.frame()!;
  f.host.request(false);
  f.elapse(DROP_MS);
  assert.equal(f.frame(), undefined);
  frame.fire('load'); frame.fire('error');
  assert.equal(f.status()!.textContent, '', 'no "could not load" for a frame that was let go');
  assert.equal(f.frame(), undefined);
  f.advance();
  assert.equal(f.status()!.textContent, '');
});

test('a narrow request inside the wait keeps the same page, with no new load and no "Loading"', () => {
  const f = fixture(); narrowThenWide(f);
  const frame = f.frame()!;
  f.elapse(DROP_MS - 5000);
  assert.equal(f.waiting(), 1);
  f.host.request(true);
  assert.equal(f.waiting(), 0, 'the wait is cancelled');
  assert.equal(f.frame(), frame);
  assert.equal(f.body.children.filter(e => e.tagName === 'IFRAME').length, 1);
  assert.equal(f.host.active(), true, 'the switch is at once, the page being there');
  assert.equal(frame.hidden, false);
  assert.equal(f.status()!.textContent, '');
  // a long stay on the phone view does not let the page go either, and the wait starts over from the next widening
  f.elapse(DROP_MS * 3);
  assert.equal(f.frame(), frame);
  f.host.request(false);
  f.elapse(DROP_MS - 1);
  assert.equal(f.frame(), frame);
  f.elapse(1);
  assert.equal(f.frame(), undefined);
});

test('the wait is armed once, however often the board is settled again', () => {
  const f = fixture(); narrowThenWide(f);
  f.host.request(false); f.host.refresh(); f.host.refresh(); f.advance();
  assert.equal(f.waiting(), 1);
  f.elapse(DROP_MS);
  assert.equal(f.frame(), undefined);
  f.host.refresh(); f.host.request(false);
  assert.equal(f.waiting(), 0, 'with no page held nothing waits');
});

test('a page with typing, attachments or sends in it is not let go until those are done', () => {
  const f = fixture(); narrowThenWide(f);
  const frame = f.frame()!;
  f.phone.held = true;
  f.elapse(DROP_MS);
  assert.equal(f.frame(), frame, 'a page with a send out stays');
  assert.equal(f.waiting(), 1, 'and is tried again');
  f.elapse(30000);
  assert.equal(f.frame(), frame);
  f.phone.held = false;
  f.elapse(5000);
  assert.equal(f.frame(), undefined, 'let go once nothing is held');
  // typing a composition
  const g = fixture(); narrowThenWide(g);
  g.doc.fire('compositionstart');
  g.elapse(DROP_MS);
  assert.ok(g.frame());
  g.doc.fire('compositionend');
  g.advance(); g.elapse(5000);
  assert.equal(g.frame(), undefined);
});

test('the page is not let go while on show, while a switch is wanted, or while it recovers or reloads', () => {
  const f = fixture(); f.host.request(true); f.connect();
  assert.equal(f.host.drop(), false, 'on show');
  assert.ok(f.frame());
  f.elapse(DROP_MS * 2);
  assert.ok(f.frame(), 'a long stay on the phone view lets nothing go');
  // a switch wanted, its page not yet ready
  const g = fixture(); g.host.request(true); g.phone.available = false; g.connect();
  assert.equal(g.host.active(), false);
  assert.equal(g.host.drop(), false, 'a switch wanted');
  assert.ok(g.frame());
  // words handed back and the Mac not ready to take them
  const h = fixture(); h.host.request(true); h.connect();
  h.desktop.restore = () => { throw Error('not yet'); };
  h.host.lost(h.source, false);
  assert.equal(h.host.drop(), false, 'recovering');
  assert.ok(h.frame());
  // the page reloading itself onto new code
  const r = fixture(); r.host.request(true); r.connect();
  r.host.lost(r.source, true);
  assert.equal(r.host.drop(), false, 'reloading');
  assert.ok(r.frame());
});

test('the relay on the board\'s live line is stopped when the page is let go', () => {
  const line = fakeLine();
  const f = fixture(undefined, undefined, { line }); f.host.request(true); f.connect();
  const relay = f.host.listen(f.source, {});
  assert.equal(line.relays.length, 1);
  assert.ok(relay);
  f.host.request(false);
  assert.equal(line.relays[0].stops, 0, 'kept while the page is kept');
  f.elapse(DROP_MS);
  assert.equal(line.relays[0].stops, 1, 'stopped once, at the drop');
  assert.equal(f.host.listen(f.source, {}), null, 'nothing is relayed to a page that was let go');
  assert.equal(line.relays.length, 1);
});

test('a narrow after the drop loads a fresh page, shows "Loading phone view" and hands the Mac\'s words over as the first narrow does', () => {
  const f = fixture(); narrowThenWide(f);
  const first = f.frame()!;
  f.elapse(DROP_MS);
  assert.equal(f.frame(), undefined);
  f.desktop.state.drafts.a.value = 'typed while wide';
  f.desktop.state.id = 'b'; f.desktop.state.home = false;
  f.host.request(true);
  const second = f.frame()!;
  assert.ok(second);
  assert.notEqual(second, first, 'a new frame, not the removed one');
  assert.equal(second.src, '/m?mac=1');
  assert.equal(second.hidden, true, 'the Mac stays usable while it loads');
  assert.equal(f.status()!.textContent, 'Loading phone view\u00a0...');
  assert.equal(f.host.active(), false);
  const again = adapter({ project: 'old', id: 'old', drafts: {} });
  assert.equal(f.host.connect(f.source, again), true);
  assert.equal(f.host.active(), true);
  assert.equal(second.hidden, false);
  assert.equal(again.state.drafts.a.value, 'typed while wide');
  assert.equal(again.state.id, 'b');
  assert.equal(f.status()!.textContent, '');
  // the page that was let go left nothing of its own behind: the words that come back are the new page's
  again.state.drafts.a.value = 'typed in the new page';
  f.host.request(false);
  assert.equal(f.desktop.state.drafts.a.value, 'typed in the new page');
});

test('a frame that failed to load is let go too, and the next narrow tries again with no lasting "could not load"', () => {
  const f = fixture(); f.host.request(true); f.frame()!.fire('load');
  assert.equal(f.status()!.textContent, 'Phone view could not load. Reload to try again.');
  f.host.request(false);
  assert.equal(f.status()!.textContent, '', 'the Mac is back and says nothing');
  f.elapse(DROP_MS);
  assert.equal(f.frame(), undefined);
  assert.equal(f.status()!.textContent, '');
  f.host.request(true);
  assert.ok(f.frame());
  assert.equal(f.status()!.textContent, 'Loading phone view\u00a0...', 'it tries again');
  assert.equal(f.connect(), true);
  assert.equal(f.host.active(), true);
});

test('a page that reloaded itself and did not come back is let go after the Mac is back on show', () => {
  const f = fixture(); f.host.request(true); f.connect();
  f.host.lost(f.source, true);
  f.frame()!.fire('load');
  assert.equal(f.host.active(), false);
  f.host.request(false);
  f.elapse(DROP_MS);
  assert.equal(f.frame(), undefined);
  assert.equal(f.status()!.textContent, '');
  assert.equal(f.stage.inert, false);
});
