// The reply chime on the Mac board and the speaker that mutes it. The page's audio
// context is a recording stand-in that, like Chrome, plays only after a click or
// key press, so a test can count chimes and read the sound each one built. Replies
// are real ones, posted to a throwaway board, and reach the page through its own
// readings of the board. The page's clock is moved forward to cross the two minute
// gap and the window's front or back is set by the page's own two questions.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { launch }: import("./resp-harness.cts").Api = require("./resp-harness.cts");

const ROOT = path.resolve(__dirname, "..");
const VIEW = { width: 1512, height: 982 };
const SHOTS = process.env.CHIME_SHOTS || "";
const MINUTE = 60 * 1000;

let fx: RespHarness;
let garden: string;
let orchard: string;
let made = 0;

before(async () => {
  fx = await launch({ files: ["board-settings.js"] });
  garden = await fx.makeProject("Garden Notes");
  orchard = await fx.makeProject("Orchard Plans");
});
after(async () => { if (fx) await fx.stop(); });

// runs in the page before its own scripts
function installStubs(armed: boolean) {
  const real = Date.now.bind(Date);
  window.__skew = 0;
  Date.now = () => real() + window.__skew;
  window.__front = { focus: true, visible: true };
  document.hasFocus = () => window.__front.focus;
  Object.defineProperty(document, "visibilityState", { configurable: true,
    get: () => (window.__front.visible ? "visible" : "hidden") });

  const audio: ReplyChimeAudio = { gesture: !!armed, made: 0, resumes: 0, contexts: [] };
  window.__audio = audio;
  for (const type of ["pointerdown", "keydown", "click"])
    addEventListener(type, () => { audio.gesture = true; }, true);
  const param: () => ReplyChimeParam = () => ({ value: 0, calls: [],
    setValueAtTime(v, t) { this.calls.push(["set", v, t]); return this; },
    linearRampToValueAtTime(v, t) { this.calls.push(["linear", v, t]); return this; },
    exponentialRampToValueAtTime(v, t) { this.calls.push(["exp", v, t]); return this; } });
  const node: (extra: ReplyChimeNodeParts) => ReplyChimeNode = extra => Object.assign<ReplyChimeNodeLinks, ReplyChimeNodeParts>({ to: [], connect(next) { this.to.push(next); return next; } }, extra);
  class Context {
    declare state: AudioContextState;
    declare currentTime: number;
    declare destination: { kind: string };
    declare gains: ReplyChimeNode[];
    declare oscs: ReplyChimeNode[];
    constructor() {
      audio.made++;
      this.state = audio.gesture ? "running" : "suspended";
      this.currentTime = 12.5;
      this.destination = { kind: "destination" };
      this.gains = [];
      this.oscs = [];
      audio.contexts.push(this);
    }
    createGain() { const n = node({ kind: "gain", gain: param() }); this.gains.push(n); return n; }
    createOscillator() {
      const n = node({ kind: "osc", type: "sine", frequency: param(),
        start(t) { this.startAt = t; }, stop(t) { this.stopAt = t; } });
      this.oscs.push(n);
      return n;
    }
    resume() { audio.resumes++; if (audio.gesture) this.state = "running"; return Promise.resolve(); }
  }
  window.AudioContext = Context as unknown as typeof AudioContext;
  window.webkitAudioContext = Context as unknown as typeof AudioContext;
  audio.rings = () => audio.contexts.flatMap(c => c.gains.filter(g => g.to.includes(c.destination))
    .map(master => ({
      volume: master.gain!.value,
      notes: c.oscs.filter(o => o.to.some(g => g.to.includes(master))).map(o => ({
        type: o.type, freq: o.frequency!.value, start: o.startAt, stop: o.stopAt, env: o.to[0].gain.calls })),
    })));
}

// the real audio context, watched and not replaced
function installSpy() {
  window.__front = { focus: true, visible: true };
  document.hasFocus = () => window.__front.focus;
  const Real = window.AudioContext;
  const seen: { made: number; oscillators: number; ctx: AudioContext | null } = { made: 0, oscillators: 0, ctx: null };
  window.__spy = seen;
  window.AudioContext = class extends Real {
    constructor(...args: ConstructorParameters<typeof AudioContext>) { super(...args); seen.made++; seen.ctx = this; }
    override createOscillator() { seen.oscillators++; return super.createOscillator(); }
  };
}

const withStubs: (armed: boolean) => () => unknown = armed => new Function("(" + installStubs.toString() + ")(" + !!armed + ");") as () => unknown;
const withSpy = () => new Function("(" + installSpy.toString() + ")();") as () => unknown;

async function open({ armed = true, prep, storage = null, viewport = VIEW }: ReplyChimeOpenOptions = {}) {
  const { context, page } = await fx.openBoard(storage, viewport, prep || withStubs(armed));
  // the squid in the Settings button turns once as the board opens (squid-spin.test.cts), which would
  // move the mark measured here; reduced motion keeps it still
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  // a turn already under way when it is asked stops at the next frame
  await page.waitForFunction(() => !document.querySelector("#setbtn .squidmark")!.getAnimations().length, { timeout: 5000 });
  const problems: string[] = [];
  page.on("console", m => {
    if (m.type() === "error" && !/fonts\.g(oogleapis|static)|Failed to load resource/.test(m.text())) problems.push(m.text());
  });
  page.on("pageerror", e => problems.push("pageerror: " + e.message));
  return { context, page, problems };
}

async function create(project: string): Promise<string> {
  return (await fx.post("/create?project=" + encodeURIComponent(project), `Chime card ${++made}`)).id;
}

const turnOf = (page: import("puppeteer-core").Page, id: string) => page.evaluate(
  id => (lastState.boxes.find(b => b.id === id) || {}).turnTs || 0, id);

// the agent answers each card; resolves once the page has read every answer
async function answer(page: import("puppeteer-core").Page, ids: string[]) {
  const before = await Promise.all(ids.map(id => turnOf(page, id)));
  for (const id of ids) await fx.post(`/reply?box=${id}`, "An answer.");
  await page.waitForFunction((ids, before) => ids.every((id, i) => {
    const b = lastState.boxes.find(x => x.id === id);
    return b && b.turnTs > before[i];
  }), { timeout: 8000 }, ids, before);
}

async function replies(page: import("puppeteer-core").Page, project: string, n = 1) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push(await create(project));
  await answer(page, ids);
  return ids;
}

const rings: (page: import("puppeteer-core").Page) => Promise<number> = page => page.evaluate(() => window.__audio.rings().length);
const nap: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));
const skew = (page: import("puppeteer-core").Page, ms: number) => page.evaluate(ms => { window.__skew = ms; }, ms);
const front = (page: import("puppeteer-core").Page, focus: boolean, visible = true) => page.evaluate((focus, visible) => {
  window.__front = { focus, visible };
}, focus, visible);
const touch: (page: import("puppeteer-core").Page) => Promise<void> = page => page.mouse.click(VIEW.width / 2, 18);   // empty bar: a click and nothing else

async function show(page: import("puppeteer-core").Page, project: string) {
  await page.click(`#tabbar .ptab[data-project="${project}"]`);
  await page.waitForFunction(o => activeProject === o, {}, project);
}

async function beside(page: import("puppeteer-core").Page) {
  await nap(1500);   // long enough for a reading of the board to come in
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test("the pencil is gone, the edit code is kept, and the speaker is a glass circle beside the squid's", async () => {
  const { context, page, problems } = await open();
  try {
    const bar = await page.evaluate(() => {
      const dress: (el: Element) => ReplyChimeDress = el => {
        const cs = getComputedStyle(el), box = el.getBoundingClientRect();
        const svg = el.querySelector("svg, .squidmark")!.getBoundingClientRect();
        return { color: cs.color, background: cs.backgroundColor, border: cs.borderTopStyle, shadow: cs.boxShadow,
          radius: cs.borderRadius, glass: el.classList.contains("qn-glass"),
          padding: cs.padding, mark: Math.round(svg.width) + "x" + Math.round(svg.height),
          markMid: [svg.left + svg.width / 2, svg.top + svg.height / 2], boxMid: [box.left + box.width / 2, box.top + box.height / 2],
          w: box.width, h: box.height, mid: box.top + box.height / 2, left: box.left, right: box.right,
          inBar: !!el.closest(".bar") };
      };
      const style: (el: Element) => (string | null)[] = el => {
        const s = el.querySelector("svg")!;
        return ["viewBox", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"].map(a => s.getAttribute(a));
      };
      const shown: (sel: string) => string = sel => getComputedStyle(document.querySelector(sel)!).display;
      const ink = document.querySelector<SVGSVGElement>("#chimebtn svg")!.getBBox();
      return { speaker: dress(document.getElementById("chimebtn")!), gear: dress(document.getElementById("setbtn")!),
        pencil: document.getElementById("editbtn"),
        waves: shown("#chimebtn .chime-waves"), x: shown("#chimebtn .chime-slash"),
        wavePaths: document.querySelectorAll("#chimebtn .chime-waves path").length,
        xPaths: document.querySelectorAll("#chimebtn .chime-slash").length,
        bodyPaths: document.querySelectorAll("#chimebtn svg > path").length,
        leftovers: document.querySelectorAll("#chimebtn mask .chime-gap").length,
        speakerStyle: style(document.getElementById("chimebtn")!),
        ink: { l: ink.x, t: ink.y, r: ink.x + ink.width, b: ink.y + ink.height },
        label: document.getElementById("chimebtn")!.getAttribute("aria-label"),
        title: document.getElementById("chimebtn")!.getAttribute("title"),
        tip: document.getElementById("chimebtn")!.dataset.tip,
        pressed: document.getElementById("chimebtn")!.getAttribute("aria-pressed"),
        editCode: typeof setEditMode };
    });
    assert.equal(bar.pencil, null, "the pencil is still on the bar");
    assert.equal(bar.speaker.inBar, true);
    assert.equal(bar.speaker.color, bar.gear.color, "the speaker is not the gear's ink");
    // the speaker and the squid each stand in a 32px circle of the same glass
    for (const [name, b] of [["speaker", bar.speaker], ["squid", bar.gear]] as const) {
      assert.equal(b.glass, true, `the ${name} is not on the glass`);
      assert.equal(b.w, 32, `the ${name}'s circle is not 32px across`);
      assert.equal(b.h, 32, `the ${name}'s circle is not 32px tall`);
      assert.equal(b.radius, "50%", `the ${name}'s box is not a circle`);
      assert.ok(Math.abs(b.markMid[0] - b.boxMid[0]) <= 0.5 && Math.abs(b.markMid[1] - b.boxMid[1]) <= 0.5,
        `the ${name}'s mark is not centred in its circle: ${JSON.stringify([b.markMid, b.boxMid])}`);
    }
    assert.notEqual(bar.speaker.background, "rgba(0, 0, 0, 0)", "the speaker's circle has no face");
    assert.equal(bar.speaker.background, bar.gear.background, "the speaker's face is not the squid's");
    assert.equal(bar.speaker.border, "none");
    assert.notEqual(bar.speaker.shadow, "none", "the speaker's circle has no edge or shadow");
    assert.equal(bar.speaker.shadow, bar.gear.shadow, "the speaker's edge is not the squid's");
    assert.equal(bar.speaker.padding, bar.gear.padding);
    assert.equal(bar.speaker.mark, "15x15");
    // the squid beside it is drawn larger (20px), so the speaker keeps the bar's 15px
    // mark rather than the squid's
    assert.ok(Math.abs(bar.speaker.mid - bar.gear.mid) <= 0.5, "the speaker and the gear are on one line");
    assert.ok(Math.abs(bar.speaker.right + 8 - bar.gear.left) <= 0.6, "the speaker's circle sits 8px left of the squid's");
    // the settings mark is the squid in its own colours now, so the speaker is held
    // to the line style the gear was drawn in: a 24 box, no fill, ink, the house's 2 stroke, round ends
    assert.deepEqual(bar.speakerStyle, ["0 0 24 24", "none", "currentColor", "2", "round", "round"],
      "the speaker's box, fill, ink, stroke width and line ends are not the bar's line style");
    assert.deepEqual(bar.speakerStyle, ["0 0 24 24", "none", "currentColor", "2", "round", "round"]);
    assert.equal(bar.bodyPaths, 1, "the speaker's body and cone are one outline");
    assert.equal(bar.wavePaths, 2, "the speaker has two sound waves");
    assert.equal(bar.xPaths, 1, "the muted slash is one stroke");
    assert.equal(bar.leftovers, 1, "the slash has no clear gap masked round it");
    assert.equal(bar.waves, "inline", "the waves are hidden while the chime is on");
    assert.equal(bar.x, "none", "the slash shows while the chime is on");
    // the house at the other end of the bar spans 18 by 18 of its 24 box (3 to 21 both ways)
    assert.ok(Math.abs((bar.ink.b - bar.ink.t) - 18) <= 1.5 && Math.abs((bar.ink.r - bar.ink.l) - 18) <= 2,
      "the speaker does not reach across its box as the house does: " + JSON.stringify(bar.ink));
    assert.ok(bar.ink.l >= 1 && bar.ink.t >= 1 && bar.ink.r <= 23 && bar.ink.b <= 23,
      "the speaker's drawing runs past the 24 box: " + JSON.stringify(bar.ink));
    assert.equal(bar.pressed, "true");
    assert.equal(bar.label, "Reply chime");
    assert.equal(bar.title, null, "the speaker still carries a browser tooltip");
    assert.equal(bar.tip, "Mute Chime");
    assert.equal(bar.editCode, "function", "the edit mode code was taken out");

    // edit mode itself still works when something asks for it
    await page.evaluate(() => setEditMode(true));
    await page.waitForSelector('.rkill[data-region="clockbox"]', { visible: true });
    assert.equal(await page.evaluate(() => document.body.classList.contains("editmode")), true);
    await page.evaluate(() => setEditMode(false));
    assert.equal(await page.evaluate(() => document.body.classList.contains("editmode")), false);
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

test("the speaker's style uses no purple or blue, and the chime code has no em dash", async () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const style = html.split("\n").filter(line => /#chimebtn|chime-slash/.test(line) && !line.includes("<button")).join("\n");
  assert.ok(style.includes("#chimebtn"), "the speaker's style rules were not found");
  assert.doesNotMatch(style, /--accent|432bff/i);
  const markup = html.split("\n").find(line => line.includes('id="chimebtn"'));
  assert.ok(markup, "the speaker's markup was not found");
  assert.doesNotMatch(markup, /--accent|432bff/i);
  const code = html.slice(html.indexOf("// ---- the reply chime"), html.indexOf("// The caret installs this callback"));
  assert.ok(code.length > 1000, "the chime code was not found");
  assert.equal(code.includes("\u2014"), false, "an em dash is in the chime code");
});

test("the sound is the chosen one: two sine notes, C5 then G5, at 60 percent", async () => {
  const { context, page } = await open();
  try {
    await replies(page, garden);
    const all: ReplyChimeRing[] = await page.evaluate(() => window.__audio.rings());
    assert.equal(all.length, 1);
    const [ring] = all;
    assert.equal(ring.volume, 0.6);
    assert.equal(ring.notes.length, 2);
    const near = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
    const when = 12.5 + 0.03;
    [[523.25, 0], [783.99, 0.23]].forEach(([freq, offset], i) => {
      const note = ring.notes[i];
      const start = when + offset;
      assert.equal(note.type, "sine");
      assert.equal(note.freq, freq);
      near(note.start!, start, "start");
      near(note.stop!, start + 0.66 + 0.03, "stop");
      assert.equal(note.env.length, 4);
      assert.deepEqual(note.env.map(c => [c[0], c[1]]), [["set", 0], ["linear", 0.24], ["exp", 0.0001], ["linear", 0]]);
      near(note.env[0][2], start, "envelope start");
      near(note.env[1][2], start + 0.045, "soft start of 45 ms");
      near(note.env[2][2], start + 0.66, "ring");
      near(note.env[3][2], start + 0.66 + 0.02, "close");
    });
  } finally { await context.close(); }
});

test("nothing rings at first load, however many replies were already waiting", async () => {
  for (const project of ["facilitator", garden, orchard]) {
    const id = await create(project);
    await fx.post(`/reply?box=${id}`, "An answer left waiting.");
  }
  const { context, page, problems } = await open();   // armed: the context would play
  try {
    await front(page, false);   // behind: even the project on screen would ring
    assert.equal(await page.evaluate(() => window.__audio.gesture), true);
    await beside(page);
    await beside(page);
    assert.equal(await rings(page), 0, "a card already waiting rang at load");
    // the same page does ring for a reply that lands after it
    await replies(page, orchard);
    assert.equal(await rings(page), 1, "the chime is not wired, so the silence proves nothing");
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

test("a burst of replies gives one chime, and the next only after two minutes", async () => {
  const { context, page, problems } = await open();
  try {
    // five replies inside one reading
    await replies(page, garden, 5);
    assert.equal(await rings(page), 1, "five replies at once did not give one chime");

    // and more through the next minute, one reading apiece
    for (let i = 0; i < 3; i++) {
      await replies(page, i % 2 ? orchard : garden);
      await beside(page);
    }
    assert.equal(await rings(page), 1, "replies one by one inside the gap rang again");

    await skew(page, 100 * 1000);
    await replies(page, garden);
    assert.equal(await rings(page), 1, "a reply 100 seconds on rang");

    await skew(page, 130 * 1000);
    await replies(page, garden);
    assert.equal(await rings(page), 2, "a reply after two minutes did not ring");

    // the gap runs from the chime, not from the silent replies before it
    await skew(page, 140 * 1000);
    await replies(page, garden);
    assert.equal(await rings(page), 2, "a reply ten seconds after a chime rang");
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

test("the gap is two minutes exactly", async () => {
  const { context, page } = await open();
  try {
    await replies(page, garden);
    assert.equal(await rings(page), 1);
    const last = Number(await page.evaluate(() => localStorage.getItem("chimelast")));
    assert.ok(last > 0, "the chime did not note when it rang");
    const at: (ms: number) => Promise<void> = ms => page.evaluate((t, ms) => {
      const real = Date.now;
      Date.now = () => t + ms;
      try { chimeRing(); } finally { Date.now = real; }
    }, last, ms);
    await at(2 * MINUTE - 1);
    assert.equal(await rings(page), 1, "one millisecond short of two minutes rang");
    await at(2 * MINUTE);
    assert.equal(await rings(page), 2, "two minutes did not ring");
  } finally { await context.close(); }
});

test("a reply on the project on screen is silent while the window is in front, another project rings", async () => {
  const { context, page, problems } = await open();
  try {
    await replies(page, "facilitator", 2);
    assert.equal(await rings(page), 0, "a reply on the tab in view rang");
    await replies(page, garden);
    assert.equal(await rings(page), 1, "a reply on another project did not ring");

    // the tab changes, so does which one is in view
    await show(page, garden);
    await skew(page, 130 * 1000);
    await replies(page, garden);
    assert.equal(await rings(page), 1, "a reply on the newly shown project rang");
    await replies(page, "facilitator");
    assert.equal(await rings(page), 2, "a reply on the project just left did not ring");

    // home shows no project, so every project rings
    await page.click("#homeico");
    await page.waitForFunction(() => document.body.classList.contains("home"));
    await skew(page, 260 * 1000);
    await replies(page, garden);
    assert.equal(await rings(page), 3, "a reply with home open did not ring");
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

test("with the window not in front every project rings, the one on screen too", async () => {
  const { context, page } = await open();
  try {
    await front(page, false);   // not focused
    await replies(page, "facilitator");
    assert.equal(await rings(page), 1, "an unfocused window stayed silent for the project on screen");

    await skew(page, 130 * 1000);
    await front(page, true, false);   // focused but hidden
    await replies(page, "facilitator");
    assert.equal(await rings(page), 2, "a hidden window stayed silent for the project on screen");

    await skew(page, 260 * 1000);
    await front(page, true, true);   // in front again
    await replies(page, "facilitator");
    assert.equal(await rings(page), 2, "the window in front rang for the project on screen");
  } finally { await context.close(); }
});

test("the speaker mutes and unmutes: waves and slash, label and state follow, nothing rings while muted", async () => {
  const { context, page, problems } = await open({ viewport: { ...VIEW, deviceScaleFactor: 3 } });
  try {
    const look = () => page.evaluate(() => {
      const b = document.getElementById("chimebtn")!;
      return { pressed: b.getAttribute("aria-pressed"), title: b.getAttribute("title"), tip: b.dataset.tip,
        waves: getComputedStyle(b.querySelector(".chime-waves")!).display,
        x: getComputedStyle(b.querySelector(".chime-slash")!).display,
        stored: (globalThis.boardSettings || localStorage).getItem("chimemuted"), label: b.getAttribute("aria-label") };
    });
    const bar: (name: string) => Promise<void> = async name => {
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.mouse.move(5, 500);
      await nap(300);
      await page.screenshot({ path: path.join(SHOTS, name + "-closeup.png"),
        clip: { x: VIEW.width - 260, y: 0, width: 260, height: 50 } });
      await page.screenshot({ path: path.join(SHOTS, name + "-bar.png"),
        clip: { x: 0, y: 0, width: VIEW.width, height: 60 } });
    };

    const on = await look();
    assert.equal(on.pressed, "true");
    assert.equal(on.waves, "inline");
    assert.equal(on.x, "none");
    assert.equal(on.stored, null);
    await bar("speaker-on");

    await page.click("#chimebtn");
    const off = await look();
    assert.equal(off.pressed, "false");
    assert.equal(off.waves, "inline", "the waves went when muted");
    assert.equal(off.x, "inline", "no slash across the speaker when muted");
    assert.equal(off.stored, "1");
    assert.equal(off.title, null);
    assert.equal(off.tip, "Unmute Chime");
    assert.equal(off.label, "Reply chime");
    await bar("speaker-off");

    await replies(page, garden);
    await replies(page, orchard);
    assert.equal(await rings(page), 0, "a muted board rang");

    await page.focus("#chimebtn");
    await page.keyboard.press("Enter");
    const again = await look();
    assert.equal(again.pressed, "true");
    assert.equal(again.waves, "inline", "the waves did not come back after unmuting");
    assert.equal(again.x, "none", "the slash stayed after unmuting");
    assert.equal(again.stored, null);
    assert.equal(again.title, null);
    assert.equal(again.tip, "Mute Chime");

    await replies(page, garden);
    assert.equal(await rings(page), 1, "an unmuted board stayed silent: the mute held back nothing else");
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

const settled: (page: import("puppeteer-core").Page) => Promise<unknown> = page => page.waitForFunction(() => !globalThis.boardSettings || !boardSettings.busy);
const onBoard = async () => (await (await fetch(fx.origin + "/settings")).json()).values.chimemuted;

test("the choice to mute is the board's setting and is kept across a reload, and so is being on", async () => {
  const { context, page, problems } = await open();
  try {
    await page.click("#chimebtn");
    await settled(page);
    assert.equal(await onBoard(), "1", "the mute did not reach the board's settings");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.body.classList.contains("layout-ready") && typeof lastState !== "undefined" && lastState);
    const pressed = () => page.evaluate(() => document.getElementById("chimebtn")!.getAttribute("aria-pressed"));
    assert.equal(await pressed(), "false", "the speaker came back on after a reload");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#chimebtn .chime-slash")!).display), "inline");
    await replies(page, garden);
    assert.equal(await rings(page), 0, "a muted board rang after a reload");

    await page.click("#chimebtn");
    await settled(page);
    assert.equal(await onBoard(), undefined, "unmuting did not clear the board's setting");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.body.classList.contains("layout-ready") && typeof lastState !== "undefined" && lastState);
    assert.equal(await pressed(), "true", "the speaker stayed muted after being turned on");
    await replies(page, orchard);
    assert.equal(await rings(page), 1);
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

test("a window that is not the one clicked takes the new choice within a reading", async () => {
  const first = await open() as ReplyChimeLaunchedBoard;
  try {
    const second = await first.context.newPage();
    await second.setViewport(VIEW);
    await second.goto(fx.origin + "/", { waitUntil: "domcontentloaded" });
    await second.waitForFunction(() => document.body.classList.contains("layout-ready") && typeof lastState !== "undefined" && lastState);
    await second.click("#chimebtn");
    // the first window is behind now, so the wait asks on a timer, not on frames
    await first.page.waitForFunction(() => document.getElementById("chimebtn")!.getAttribute("aria-pressed") === "false",
      { timeout: 5000, polling: 200 });
    // the choice is the board's, so it is put back for the tests after this one
    await second.click("#chimebtn");
    await settled(second);
    assert.equal(await onBoard(), undefined);
  } finally { await first.context.close(); }
});

test("without a click the chime is skipped, never queued, and the first click arms the next", async () => {
  const { context, page, problems } = await open({ armed: false });
  try {
    await replies(page, garden);
    assert.equal(await rings(page), 0, "a chime played with no click on the page");
    assert.equal(await page.evaluate(() => localStorage.getItem("chimelast")), null,
      "a chime that could not play was counted as one that rang");

    await touch(page);
    await beside(page);
    await beside(page);
    assert.equal(await rings(page), 0, "the skipped chime was held and played on the first click");
    assert.ok(await page.evaluate(() => window.__audio.resumes) > 0, "the first click did not wake the audio");

    await replies(page, garden);
    assert.equal(await rings(page), 1, "the next reply after the click did not ring at once");
    assert.equal(await page.evaluate(() => window.__audio.made), 1, "more than one audio context was made");
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});

// headless Chrome counts the page as already clicked, so Chrome's own click rule
// cannot be shown here; the stand-in above holds the page to it. This one shows
// the sound builds and runs on the browser's own audio context
test("a real audio context starts both notes", async () => {
  const { context, page, problems } = await open({ prep: withSpy() });
  try {
    await touch(page);
    await replies(page, garden);
    const seen = await page.evaluate(() => ({ made: window.__spy.made, oscillators: window.__spy.oscillators }));
    assert.equal(seen.made, 1);
    assert.equal(seen.oscillators, 2, "the two notes were not both started");
    await page.waitForFunction(() => window.__spy.ctx.state === "running" && window.__spy.ctx.currentTime > 0.2, { timeout: 5000 });
    assert.deepEqual(problems, []);
  } finally { await context.close(); }
});
