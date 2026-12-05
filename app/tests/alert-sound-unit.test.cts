// The sound a card's finished work asks for (card-logic.js, "the sound a card's finished
// work asks for"), with no browser: the section is cut out of the file and run in a vm with
// a fake AudioContext that records every oscillator's frequency, start and stop and every
// gain step. The Glass set is checked against the numbers the alert sounds mock's own code
// gives at its starting settings (pitch 0, speed 100, ring 100, volume 100, step 100):
// Gentle is C5 and G5 swelling in 0.08 s apart, Attention E5 and B5 struck three times,
// Urgent G5 and D6 struck five times, each note three or four partials, every level's own
// gain 1 under the board's output level of 0.6. Then the page's rule for when a sound rang
// (alertRings: the reply chime's own, a rise in a card's rang.at, a new card's only when it
// is later than the clock before, the first reading a baseline, an older late reading
// nothing) and the choice among several (alertLoudest). The pages' use of them is
// alert-sound-pages.test.cts, the server's side test_sounds.py
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(APP, "card-logic.js"), "utf8");
const FIRST = "// ---- the sound a card's finished work asks for", LAST = "// ---- end of the sound a card's finished work asks for";
const start = LOGIC.indexOf(FIRST), end = LOGIC.indexOf(LAST);
assert.ok(start >= 0 && end > start, "card-logic.js has no section for the sound a card's finished work asks for");
const SEGMENT = LOGIC.slice(start, end);

type Level = "gentle" | "attention" | "urgent";
interface Step { kind: string; value: number; at: number }
interface Param { value: number; events: Step[] }
interface Node { kind: "gain" | "osc" | "destination"; gain?: Param; frequency?: Param; to?: Node; started?: number; stopped?: number;
  type?: string }
interface Ring { level: Level; at: number }
interface Seen { first: boolean; at: Map<string, number>; clock: number }
interface Reading { id: string; rang?: { level: Level; at: number } }
interface Api {
  alertSound(ctx: unknown, when: number, level: Level): number;
  alertRings(boxes: Reading[] | null | undefined, now: number, seen: Seen): Ring[];
  alertLoudest(list: { level: string }[]): string | null;
  ALERT_TUNE: Record<string, number>;
}

function param(value = 0): Param {
  const p: Param = { value, events: [] };
  return Object.assign(p, {
    setValueAtTime(v: number, t: number){ p.events.push({ kind: "set", value: v, at: t }); },
    linearRampToValueAtTime(v: number, t: number){ p.events.push({ kind: "lin", value: v, at: t }); },
    exponentialRampToValueAtTime(v: number, t: number){ p.events.push({ kind: "exp", value: v, at: t }); },
  });
}

// a context that keeps every node it makes, and the section run against it
function make(){
  const nodes: Node[] = [];
  const destination: Node = { kind: "destination" };
  const ctx = {
    destination,
    createGain(){ const n: Node = { kind: "gain", gain: param(1), to: undefined }; nodes.push(n); return Object.assign(n, { connect(d: Node){ n.to = d; } }); },
    createOscillator(){
      const n: Node = { kind: "osc", frequency: param(440) };
      nodes.push(n);
      return Object.assign(n, { connect(d: Node){ n.to = d; }, start(t: number){ n.started = t; }, stop(t: number){ n.stopped = t; } });
    },
  };
  const context = vm.createContext({});
  vm.runInContext(SEGMENT + "\nthis.api = { alertSound, alertRings, alertLoudest, ALERT_TUNE };", context);
  const api = (context as { api: Api }).api;
  return { api, ctx, nodes, destination };
}

const close = (a: number, b: number, eps = 0.0006) => Math.abs(a - b) <= eps;

// what one play of a level made: its notes (the first, plain partial of each), the lengths
// and the gains, and how many oscillators in all
function heard(level: Level, when = 0){
  const { api, ctx, nodes, destination } = make();
  const length = api.alertSound(ctx, when, level);
  const gains = nodes.filter(n => n.kind === "gain"), oscs = nodes.filter(n => n.kind === "osc");
  const out = gains[0], sound = gains[1];
  // each oscillator goes to its own gain, which goes to the sound's gain
  for (const o of oscs) {
    assert.equal(o.to!.kind, "gain");
    assert.equal(o.to!.to, sound, "a note's gain goes to the sound's gain");
  }
  const perNote = level === "urgent" ? 4 : 3;
  const notes = oscs.filter((_, i) => i % perNote === 0).map(o => {
    const g = o.to!.gain!.events;
    return { hz: o.frequency!.events[0].value, start: o.started!, ring: g[2].at - o.started!, peak: g[1].value,
             attack: g[1].at - o.started! };
  });
  return { length, out, sound, outTo: out.to, soundTo: sound.to, destination, oscillators: oscs.length, notes, oscs, perNote };
}

const at = (n: { start: number }) => Number(n.start.toFixed(4));
const NOTES: Record<Level, { hz: number; start: number; ring: number }[]> = {
  gentle: [{ hz: 523.251, start: 0, ring: 1.4 }, { hz: 783.991, start: 0.08, ring: 1.4 }],
  attention: [[0, 0.65], [0.28, 0.65], [0.48, 0.975]].flatMap(([t, ring]) => [
    { hz: 659.255, start: t, ring }, { hz: 987.767, start: t + 0.03, ring }]),
  urgent: [[0, 0.36], [0.2, 0.36], [0.36, 0.36], [0.48, 0.36], [0.57, 0.72]].flatMap(([t, ring]) => [
    { hz: 783.991, start: t, ring }, { hz: 1174.659, start: t + 0.015, ring }]),
};
const SHAPE: Record<Level, { peak: number; attack: number; oscillators: number; length: number }> = {
  gentle: { peak: 0.0992, attack: 0.12, oscillators: 6, length: 1.5 },
  attention: { peak: 0.0942, attack: 0.035, oscillators: 18, length: 1.505 },
  urgent: { peak: 0.0966, attack: 0.015, oscillators: 40, length: 1.325 },
};

for (const level of ["gentle", "attention", "urgent"] as Level[]) {
  test(`${level}: the notes, their times, rings, peak and attack are the mock's at its starting settings`, () => {
    const h = heard(level);
    assert.equal(h.notes.length, NOTES[level].length, "the number of notes");
    h.notes.forEach((n, i) => {
      const want = NOTES[level][i];
      assert.ok(close(n.hz, want.hz), `note ${i}: ${n.hz} Hz, wanted ${want.hz}`);
      assert.ok(close(n.start, want.start), `note ${i} starts at ${n.start}, wanted ${want.start}`);
      assert.ok(close(n.ring, want.ring), `note ${i} rings ${n.ring}, wanted ${want.ring}`);
      assert.ok(close(n.peak, SHAPE[level].peak, 1e-9), `note ${i} peaks at ${n.peak}`);
      assert.ok(close(n.attack, SHAPE[level].attack, 1e-9), `note ${i} attacks over ${n.attack}`);
    });
    assert.equal(h.oscillators, SHAPE[level].oscillators);
    assert.ok(close(h.length, SHAPE[level].length, 1e-9), `it is ${h.length} s long, wanted ${SHAPE[level].length}`);
  });

  test(`${level}: the sound's own gain is 1 under the board's output level of 0.6, into the destination`, () => {
    const h = heard(level);
    assert.equal(h.out.gain!.value, 0.6);
    assert.equal(h.sound.gain!.value, 1);
    assert.equal(h.outTo, h.destination);
    assert.equal(h.soundTo, h.out);
  });

  test(`${level}: each note is a soft pure sine in the chime's shape, partial by partial`, () => {
    const h = heard(level, 2);
    for (const o of h.oscs) {
      const f = o.frequency!.events, g = o.to!.gain!.events;
      assert.equal(f.length, 1);
      assert.deepEqual(g.map(e => e.kind), ["set", "lin", "exp", "lin"]);
      assert.equal(g[0].value, 0);
      assert.equal(g[2].value, 0.0001);
      assert.equal(g[3].value, 0);
      // it falls to silence 20 ms after its ring and the oscillator stops 10 ms after that
      assert.ok(close(g[3].at, g[2].at + 0.02, 1e-9));
      assert.ok(close(o.stopped!, g[3].at + 0.01, 1e-9));
      assert.ok(o.started! >= 2, "a note starts no earlier than when it was asked for");
    }
  });
}

test("gentle's notes carry a slow shimmer: a copy a hair above, and a soft octave", () => {
  const h = heard("gentle");
  const first = h.oscs.slice(0, 3);
  const hz = first.map(o => o.frequency!.events[0].value);
  assert.ok(close(hz[0], 523.251), `${hz[0]}`);
  assert.ok(close(hz[1], 523.251 * 1.0022), `${hz[1]}`);
  assert.ok(close(hz[2], 1046.502), `${hz[2]}`);
  const peaks = first.map(o => o.to!.gain!.events[1].value);
  [1, 0.35, 0.05].forEach((ratio, i) => assert.ok(close(peaks[i], 0.0992 * ratio, 1e-9), `partial ${i} peaks at ${peaks[i]}`));
  // the octave rings for half the note's length, the copy for all of it
  const ring = first.map(o => o.to!.gain!.events[2].at - o.started!);
  assert.ok(close(ring[0], 1.4, 1e-9) && close(ring[1], 1.4, 1e-9) && close(ring[2], 0.7, 1e-9), ring.join(", "));
});

test("a sound asked for at a time starts there, and the time it answers is its length", () => {
  const h = heard("attention", 10);
  assert.ok(close(h.notes[0].start, 10, 1e-9));
  assert.ok(close(h.length, 1.505, 1e-9));
  assert.deepEqual(h.notes.map(at).map(t => Number((t - 10).toFixed(4))), [0, 0.03, 0.28, 0.31, 0.48, 0.51]);
});

test("the sliders are the mock's starting ones for Glass", () => {
  const { api } = make();
  assert.deepEqual({ ...api.ALERT_TUNE }, { pitch: 0, speed: 100, ring: 100, volume: 100, step: 100 });
});

// ---- when a sound rang
const ring = (id: string, at: number, level: Level = "gentle"): Reading => ({ id, rang: { level, at } });
const plain = (id: string): Reading => ({ id });
function watcher(){
  const { api } = make();
  const seen: Seen = { first: true, at: new Map(), clock: 0 };
  return { seen, read: (boxes: Reading[] | null | undefined, now: number) => Array.from(api.alertRings(boxes, now, seen)).map(r => ({ ...r })) };
}

test("the first reading only sets the baseline: a card that already rang rings nothing", () => {
  const w = watcher();
  assert.deepEqual(w.read([ring("m1", 90, "urgent"), plain("m2")], 100), []);
  assert.equal(w.seen.first, false);
  assert.equal(w.seen.clock, 100);
  assert.equal(w.seen.at.get("m1"), 90);
  assert.equal(w.seen.at.get("m2"), 0);
});

test("a card seen before rings when its rang.at rose, once", () => {
  const w = watcher();
  w.read([plain("m1")], 100);
  assert.deepEqual(w.read([plain("m1")], 101), [], "nothing rose");
  assert.deepEqual(w.read([ring("m1", 105, "attention")], 106), [{ level: "attention", at: 105 }]);
  assert.deepEqual(w.read([ring("m1", 105, "attention")], 107), [], "the same ring is not read again");
  assert.deepEqual(w.read([ring("m1", 120, "urgent")], 121), [{ level: "urgent", at: 120 }], "the next ring rises again");
});

test("a card new to the page rings only when its ring is later than the clock of the reading before", () => {
  const w = watcher();
  w.read([plain("m1")], 100);
  assert.deepEqual(w.read([plain("m1"), ring("m2", 99)], 110), [], "it rang before the last reading");
  assert.deepEqual(w.read([plain("m1"), plain("m2"), ring("m3", 111)], 120), [{ level: "gentle", at: 111 }],
    "it rang after the last reading's clock");
  assert.deepEqual(w.read([plain("m1"), plain("m2"), ring("m3", 111), ring("m4", 120)], 130), [],
    "a ring at exactly the clock before is not later than it");
});

test("a reading that arrives late with older numbers changes nothing", () => {
  const w = watcher();
  w.read([plain("m1")], 100);
  assert.equal(w.read([ring("m1", 150)], 151).length, 1);
  assert.deepEqual(w.read([ring("m1", 120)], 125), [], "older than the newest seen");
  assert.equal(w.seen.at.get("m1"), 150, "the newest is kept");
  assert.equal(w.seen.clock, 151, "and so is the newest clock");
  assert.deepEqual(w.read([ring("m1", 150)], 152), []);
});

test("several cards ringing in one reading are all returned", () => {
  const w = watcher();
  w.read([plain("m1"), plain("m2")], 100);
  assert.deepEqual(w.read([ring("m1", 101, "gentle"), ring("m2", 102, "urgent")], 103),
    [{ level: "gentle", at: 101 }, { level: "urgent", at: 102 }]);
});

test("a reading with no cards, or none at all, is read as no card", () => {
  const w = watcher();
  assert.deepEqual(w.read(null, 100), []);
  assert.deepEqual(w.read(undefined, 101), []);
  assert.deepEqual(w.read([], 102), []);
  assert.equal(w.seen.clock, 102);
});

test("a board clock that is missing leaves a new card silent rather than ringing every one", () => {
  const w = watcher();
  w.read([plain("m1")], NaN);
  assert.deepEqual(w.read([plain("m1"), ring("m2", 5)], NaN), []);
});

// ---- the loudest
test("alertLoudest: urgent over attention over gentle", () => {
  const { api } = make();
  assert.equal(api.alertLoudest([{ level: "gentle" }]), "gentle");
  assert.equal(api.alertLoudest([{ level: "gentle" }, { level: "attention" }]), "attention");
  assert.equal(api.alertLoudest([{ level: "urgent" }, { level: "attention" }, { level: "gentle" }]), "urgent");
  assert.equal(api.alertLoudest([{ level: "attention" }, { level: "urgent" }]), "urgent");
});

test("alertLoudest: nothing, and a level it does not know, is none", () => {
  const { api } = make();
  assert.equal(api.alertLoudest([]), null);
  assert.equal(api.alertLoudest([{ level: "booming" }]), null);
  assert.equal(api.alertLoudest([{ level: "booming" }, { level: "gentle" }]), "gentle");
});
