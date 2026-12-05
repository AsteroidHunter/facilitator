// The open ticket's shade (--lift, 0 1px 2px and 0 6px 18px) reaches 24px under the ticket, and the ticket sits 1px
// higher than its box, so 23px under the box. A section of the list is a scroller and clips at its own foot, so the
// shade of an open LAST ticket, with the section fitting or scrolled to its end, ended in a straight line where the
// foot padding ended: 9px on the Mac board (a new project with one ticket showed it), 17px on the phone.
// The Mac board gives the shade the room it lacks without moving anything: the list reaches --shade-room (15px) further
// past its seat (--list-air, 7 and 15), the section is padded by as much, the new-card plus is placed by the 7px it was,
// and the foot fade ends --room-cut higher while the section can still scroll, so rows fade where they always did.
// The phone's list holds the drawer's layout, which reads the list's reach and the section's padding, so nothing there
// moves: the foot fade is at least --foot-fade deep, and the shade dissolves in it instead of ending in a line.
// Read off the pages without a browser: the style sheets, and the stops of the foot fade worked out for each scroll.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const MAC = read("index.html"), PHONE = read("m.html"), ONBOARDING = read("onboarding.html"), TOKENS = read("card-tokens.css");

const rule = (html: string, head: string) => {
  const at = html.indexOf(head);
  assert.ok(at >= 0, head);
  return html.slice(at, html.indexOf("}", at)).replace(/\s+/g, " ");
};
const decl = (block: string, name: string) => {
  const m = block.match(new RegExp("(?:^|[;{ ])" + name.replace(/[-]/g, "\\-") + ":([^;]+);"));
  assert.ok(m, name + " in " + block.slice(0, 80));
  return m![1].trim();
};

// the reach of the lift: the largest of each layer's push down and blur, read off the token
const lift = /--lift:([^;]+);/.exec(TOKENS)![1];
const reach = Math.max(...[...lift.matchAll(/(-?[\d.]+)(?:px)? (-?[\d.]+)px (-?[\d.]+)px/g)].map(m => Number(m[2]) + Number(m[3])));
const RISE = 1;   // .trow.on is raised by translateY(-1px)

test("the lift reaches 24px, and the open ticket rises 1px", () => {
  assert.equal(reach, 24);
  assert.match(rule(MAC, "  .trow.on{"), /transform:translateY\(-1px\);/);
  assert.match(rule(MAC, "  .trow.on{"), /box-shadow:var\(--lift\);/);
});

for (const [name, html] of [["the Mac board", MAC], ["the onboarding", ONBOARDING]] as const) {
  test(`${name}: the section's foot has the room for the whole shade, and the list reaches as far past its seat`, () => {
    const room = Number(/--shade-room:(\d+)px;/.exec(html)![1]);
    const air = Number(/--list-air:(\d+)px;/.exec(html)![1]);
    assert.equal(air, 7 + room, "--list-air is the seat's 7px and the room");
    const pane = rule(html, "  .tikpane{");
    assert.match(pane, /calc\(var\(--ch\)\*0\.0096 \+ var\(--shade-room\)\)/, "the foot padding holds the room");
    // the foot padding (.0096 of --ch, 8.64 at the 900px stage the board's default window gives) and the room hold the
    // shade; on a short window (--ch 600) 2px of its far tail, under 1 percent of ink, is all that is left out
    for (const ch of [900, 1000]) assert.ok(ch * 0.0096 + room >= reach - RISE - 0.5, `at --ch ${ch} the foot holds ${reach - RISE}`);
    assert.ok(600 * 0.0096 + room >= reach - RISE - 2.5);
    // a row revealed by scrolling stands clear of the ramp, which now ends the room higher
    assert.match(pane, /scroll-padding-block:var\(--listfade\) calc\(var\(--listfade\) \+ var\(--shade-room\)\);/);
    assert.match(rule(html, "  #tiklist{"), /margin:0 calc\(var\(--list-side\)\*-1\) calc\(var\(--list-air\)\*-1\)/, "the list's foot reaches --list-air past its seat");
  });
}

test("the Mac board: the plus stands where it stood, and the holder says how much of the reach is room", () => {
  assert.match(rule(MAC, "  body.focus #tickets{"), /--shade-room:15px; --list-air:22px;/);
  assert.match(rule(MAC, "  body.focus #tiknew{"), /margin:calc\(var\(--list-air\) - var\(--shade-room\) \+ var\(--plus-dist\) - 6px - /, "it takes the room back");
  // the pinned list's foot margin and the fit's reach read --list-air alone, so they take the room in with it
  assert.match(rule(MAC, "  #tiklist.pins{"), /margin-bottom:calc\(var\(--list-air\)\*-1 - var\(--tik-grow, 0px\)\);/);
  assert.match(MAC, /const air = parseFloat\(getComputedStyle\(holder\)\.getPropertyValue\("--list-air"\)\) \|\| 0;/);
});

// the stops of the foot fade, as a section scrolled --downband (0 to 22) from its end draws them: the distances up from
// the section's foot, for the ramp's start (opaque) and its end (clear)
function footRamp(html: string, selector: string, downband: number, vars: Record<string, number>) {
  const pane = rule(html, selector) + ";";
  const mask = decl(pane.replace("-webkit-mask-image", "x-mask-image"), "mask-image");
  const inner = mask.slice(mask.indexOf("(") + 1, mask.lastIndexOf(")"));
  const parts: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "(") depth++;
    else if (inner[i] === ")") depth--;
    else if (inner[i] === "," && depth === 0) { parts.push(inner.slice(from, i).trim()); from = i + 1; }
  }
  parts.push(inner.slice(from).trim());
  const foot = parts.slice(-4).map(part => {
    const m = /^rgba\(0,0,0,([\d.]+)\) (.+)$/.exec(part);
    assert.ok(m, part);
    return { alpha: Number(m![1]), at: m![2] };
  });
  const up = (text: string) => {
    let out = text.trim();
    out = out.replace(/var\(--downband, 0px\)/g, String(downband));
    out = out.replace(/var\(--room-cut\)/g, String(vars["--room-cut"]));
    out = out.replace(/var\(--foot-fade\)/g, String(vars["--foot-fade"]));
    out = out.replace(/^calc\(100% - (.*)\)$/, (_: string, d: string) => "(" + d.replace(/ - /g, " + ") + ")").replace(/^100%$/, "(0)");
    return Function("return " + out)() as number;   // the distance up from the foot
  };
  return foot.map(s => ({ alpha: s.alpha, up: up(s.at) }));
}

test("the Mac board: the foot fade is where it was for a section 4px or more from its end, and slides out over the room at the end", () => {
  const room = 15;
  const old = (d: number) => [d, d * 0.72, d * 0.38, 0];                 // the foot fade before: up from the foot, ramp start to end
  for (const d of [0, 1, 2, 3, 4, 5, 10, 22]) {
    const cut = Math.min(room, d * 4);
    const now = footRamp(MAC, "  .tikpane{", d, { "--room-cut": cut }).map(s => s.up);
    const was = old(d).map(v => v);
    // the same ramp, laid --room-cut higher
    now.forEach((up, i) => assert.ok(Math.abs(up - (was[i] + cut)) < 1e-9, `stop ${i} at ${d}: ${up} vs ${was[i] + cut}`));
    // and from 4px of scroll out it is exactly --shade-room higher, where the section's foot padding now ends 15px lower
    if (d >= 4) assert.equal(cut, room);
  }
  // at the end of the section nothing fades: the whole foot, the room included, is drawn in full
  const end = footRamp(MAC, "  .tikpane{", 0, { "--room-cut": 0 });
  assert.deepEqual(end.map(s => s.up), [0, 0, 0, 0]);
  assert.equal(end[0].alpha, 1);
  // the shade's room is what the ramp slid over: 15px, and the unscrolled section is 22px from fully faded at its foot
  assert.match(rule(MAC, "  .tikpane{"), /--room-cut:min\(var\(--shade-room\), calc\(var\(--downband, 0px\)\*4\)\);/);
});

test("the Mac board: the pinned list's sections and the onboarding's wear the same foot fade", () => {
  const pins = rule(MAC, "  #tiklist.pins .tikpane{\n    -webkit-mask-image");
  assert.equal((pins.match(/var\(--room-cut\)/g) || []).length >= 8, true);
  const ob = rule(ONBOARDING, "  .tikpane{");
  assert.match(ob, /--room-cut:min\(var\(--shade-room\), calc\(var\(--downband, 0px\)\*4\)\);/);
  assert.equal((ob.match(/var\(--room-cut\)/g) || []).length >= 8, true);
});

test("the phone: nothing the drawer reads moves, and the foot fade is at least 8 deep so the shade does not end in a line", () => {
  // the drawer's layout reads these (listFoot, place, reachList): they are what they were
  assert.match(rule(PHONE, "  #tiklist{"), /--list-air:calc\(7 \* var\(--u\)\);/);
  assert.match(rule(PHONE, "  #tiklist{"), /margin:0 calc\(var\(--list-side\) \* -1\) calc\(var\(--list-air\) \* -1\)/);
  assert.match(rule(PHONE, "  .tikpane{"), /calc\(var\(--list-air\) \+ var\(--edge-drawn\) \+ 10 \* var\(--u\)\)/);
  const pane = rule(PHONE, "  .tikpane{");
  assert.match(pane, /--foot-fade:max\(var\(--downband, 0px\), calc\(8 \* var\(--u\)\)\);/);
  // the foot is padded 17u and a little, the fade 8u: a ticket at the end is never in it, and a section 8px or more from its
  // end wears the ramp it did, as deep as the section can still scroll
  const padded = 7 + 10;
  assert.ok(8 < padded);
  for (const d of [0, 3, 8, 12, 22]) {
    const depth = Math.max(d, 8);
    const now = footRamp(PHONE, "  .tikpane{", d, { "--foot-fade": depth }).map(s => s.up);
    [depth, depth * 0.72, depth * 0.38, 0].forEach((v, i) => assert.ok(Math.abs(now[i] - v) < 1e-9, `stop ${i} at ${d}`));
    if (d >= 8) now.forEach((up, i) => assert.ok(Math.abs(up - [d, d * 0.72, d * 0.38, 0][i]) < 1e-9, "as before from 8px out"));
  }
  assert.equal((rule(PHONE, "  #tiklist.pins .tikpane{\n    -webkit-mask-image").match(/var\(--foot-fade\)/g) || []).length >= 6, true);
});
