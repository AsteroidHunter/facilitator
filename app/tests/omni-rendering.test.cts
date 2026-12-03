// Cross-surface wiring checks for the three shipped HTML renderers. Browser
// geometry is covered separately when an owned background Chrome window exists;
// these checks keep every surface on the same left-art/title/right-meta order.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync, statSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const source: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");

for (const name of ["index.html", "m.html", "page.html"]){
  test(`${name} renders Omni art before the normal title and right metadata`, () => {
    const html = source(name);
    // the board and the phone colour an Omni row by its state like any other
    // row; the typed page still holds it white
    if (name === "page.html") assert.match(html, /\.trow\.omni-ticket\{background:#fff\}/);
    else assert.doesNotMatch(html, /\.trow\.omni-ticket\{[^}]*background/, `${name} paints Omni rows a fill of their own`);
    assert.match(html, /\.omni-art\{[^}]*object-fit:contain/s);
    assert.match(html, /\.box\.omni-card\{background:#fff !important\}/);
    assert.ok(
      /const inner = h\("div", "trowin"\);\s*(?:const omni = )?appendOmniRowArt\(r, inner, b\);\s*const ttl = h\("div", "ttl", b\.title\);\s*inner\.appendChild\(ttl\);\s*const meta = h\("div", "tmeta"\);/.test(html),
      `${name} changed the art/title/meta order or restored a ticket number prefix`);
    assert.match(html, /syncOmniCard\(els\[b\.id\], b\)/,
      `${name} does not decorate the initially built expanded card`);
    assert.match(html, /syncOmniCard\(el, b\)/,
      `${name} does not follow an inline title rename`);
  });
}

// the card's own title and the art beside it, on the two pages that load the
// shared card logic: [page, the title's font size, the open card's selector
// prefix and its title size where the page has a separate open-card rule]
for (const [name, size, open] of [["index.html", "17.5px", ["body.focus .box.sel", "calc\\(27px \\* var\\(--ts\\)\\)"]], ["m.html", "21.6px", null]] as [string, string, [string, string] | null][]){
  test(`${name} names the card Omni Card, sizes its art to the title and sweeps it`, () => {
    const html = source(name);
    assert.match(html, /const titleEl = h\("span", "title", omniCardTitle\(b\.title\)\)/,
      `${name} builds the card title from its stored title`);
    assert.match(html, /!el\.titleEl\.isContentEditable && !el\.omniSweep/,
      `${name} lets a poll write the title over a running sweep`);
    assert.match(html, /omniCardTitle\(b\.title\)[\s\S]{0,400}syncOmniCard\(el, b\)/);
    // the art is one em of the title's own font size, at its natural width
    // (the phone draws its size in the page's own pixel, and keeps its line at whole pixels)
    const plain = size.replace(".", "\\.");
    // (and the text size scales both, the art and the title, by the same --ts)
    const sized = name === "m.html" ? `calc\\(${plain.replace("px", "")} \\* var\\(--u\\) \\* var\\(--ts\\)\\)` : plain;
    const line = name === "m.html" ? `calc\\(1\\.25 \\* ${plain} \\* var\\(--ts\\)\\)` : "1\\.25";
    assert.match(html, new RegExp(`\\.title\\{[^}]*font:${name === "m.html" ? 700 : 625} ${sized}/${line}`));
    const art = /\.omni-card-art\{([^}]*)\}/.exec(html)![1];
    assert.match(art, new RegExp(`font-size:${sized}`));
    assert.match(art, /width:auto; height:1em/);
    assert.doesNotMatch(art, /height:(44|66)px/);
    if (open){
      const [prefix, px] = open;
      assert.ok(html.includes(`${prefix} .title{`) && new RegExp(`${prefix.replace(/\./g, "\\.")} \\.title\\{[^}]*font:700 ${px}/1\\.25`).test(html));
      assert.match(html, new RegExp(`${prefix.replace(/\./g, "\\.")}\\.omni-card \\.omni-card-art\\{order:10; font-size:${px};`));
    }
    // the light: a container with no z-index of its own, so its two layers blend
    // with the card, the warmth multiplied and the glare screened, each on the
    // card's diagonal with a sun riding it, all moved by the script's --omni-p
    const sweepRule = /^\s*\.omni-sweep\{([^}]*)\}/m.exec(html);
    const sweep = sweepRule![1];
    assert.match(sweep, /position:absolute; inset:0; pointer-events:none; --omni-p:-1/);
    assert.doesNotMatch(sweep, /z-index|isolation|opacity|transform|filter/);
    const layer: (which: string) => string = which => (new RegExp(`^\\s*\\.omni-sweep::${which}\\{([^}]*)\\}`, "m").exec(html) || [])[1] || "";
    assert.match(layer("before"), /mix-blend-mode:multiply;[\s\S]*radial-gradient\(circle at var\(--omni-x\) var\(--omni-y\)[\s\S]*linear-gradient\(var\(--omni-dir\)/);
    assert.match(layer("after"), /mix-blend-mode:screen;[\s\S]*radial-gradient\(circle at var\(--omni-x\) var\(--omni-y\)[\s\S]*linear-gradient\(var\(--omni-dir\)/);
    // a card lays the light corner to corner; a row at 45 degrees with a smaller sun
    assert.match(sweep, name === "m.html"
      ? /--omni-dir:to top right; --omni-sun:calc\(160 \* var\(--u\)\); --omni-core:calc\(50 \* var\(--u\)\);/
      : /--omni-dir:to top right; --omni-sun:160px; --omni-core:50px;/);
    assert.match(html, name === "m.html"
      ? /\.trow > \.omni-sweep\{--omni-dir:45deg; --omni-sun:calc\(56 \* var\(--u\)\); --omni-core:calc\(18 \* var\(--u\)\)\}/
      : /\.trow > \.omni-sweep\{--omni-dir:45deg; --omni-sun:56px; --omni-core:18px\}/);
    // less yellow: every colour in the light and the glint's edge is white with
    // at most a trace of warmth, red over blue by no more than 25
    const block = html.slice(sweepRule!.index, html.indexOf("@keyframes omni-glint"));
    for (const [, r, g, b] of [...block.matchAll(/rgba\((\d+),(\d+),(\d+),/g)]){
      assert.ok(Number(r) - Number(b) <= 25 && Math.abs(Number(r) - Number(g)) <= 15, `rgb(${r},${g},${b}) is too warm`);
    }
    // no yellow or gold left: the warmth is warm white, the glare near white
    assert.doesNotMatch(html, /rgba\(224,176,64|rgba\(255,214,110/);
    // brighter: the glare's core and its sun are full white, and the warmth
    // stands at .58 across the diagonal and .7 at the sun
    assert.match(layer("after"), /rgba\(255,255,253,1\) 0,[\s\S]*rgba\(255,255,253,1\) var\(--omni-c\),/);
    assert.match(layer("before"), /rgba\(255,242,232,\.88\) 0,[\s\S]*rgba\(255,242,232,\.78\) var\(--omni-c\),/);
    // the old star and its halo are gone
    assert.doesNotMatch(html, /omni-star/);
    // the glint: fixed on the screen so the card's clip cannot cut it, a tiny
    // white core, a long thin cross of rays longer than its thin diagonals, and
    // a 300 ms pop, hold and shrink with a small turn
    const glint = /\.omni-glint\{([^}]*)\}/.exec(html)![1];
    assert.match(glint, /position:fixed; width:8px; height:8px; margin:-4px 0 0 -4px;/);
    assert.match(glint, /radial-gradient\(circle, #fff 0, #fff 34%/);
    assert.match(glint, /animation:omni-glint 300ms both/);
    const dims: (which: string) => number[] = which => /width:(\d+)px; height:(\d+)px/
      .exec(new RegExp(`^\\s*\\.omni-glint${which}\\{([^}]*)\\}`, "m").exec(html)![1])!.slice(1).map(Number);
    const [across, thick] = dims("::before"), [thin, tall] = dims("::after"), [diagonal, fine] = dims(" i");
    assert.ok(across === tall && thick === thin && across >= 60 && thick <= 3, "the long cross");
    assert.ok(diagonal < across && fine < thick, "the diagonals are shorter and thinner");
    assert.match(html, /\.omni-glint i:first-child\{transform:rotate\(45deg\)\}\s*\.omni-glint i:last-child\{transform:rotate\(-45deg\)\}/);
    const keys = /@keyframes omni-glint\{([\s\S]*?)\}\}/.exec(html)![1];
    assert.match(keys, /^\s*0%\{transform:scale\(0\) rotate\(-?\d+deg\)/);
    assert.match(keys, /30%\{transform:scale\(1\) rotate\(0deg\)/);   // open by 90 of the 300 ms
    assert.match(keys, /55%\{transform:scale\(1\)/);                  // held
    assert.match(keys, /100%\{transform:scale\(0\)/);                 // and gone
  });
}

test("a working Omni row runs the ordinary white shimmer, once as its card turns green, and no light of its own", () => {
  const html = source("index.html");
  assert.match(html, /\.trow\.working\.sweep > \.trowin::after\{[^}]*rgba\(255,255,255,\.55\) 50%[^}]*animation:ticket-working-shimmer 1\.6s linear both/);
  // the shimmer is drawn in the row's inner box, which clips it, since the row itself clips nothing (the pin shows in the margin)
  assert.match(html, /\.trow\.working > \.trowin\{position:relative; overflow:hidden; border-radius:inherit\}/);
  // no rule reaches an Omni row's own ::before or ::after, so the ordinary one applies unchanged
  assert.doesNotMatch(html, /\.omni-ticket[^{}]*::(before|after)/, "an Omni row draws a working light of its own");
  assert.doesNotMatch(html, /\.omni-ticket\.working/);
});

test("the three optimized supplied artworks are distinct WebP assets", () => {
  const bytes = [];
  for (let number = 1; number <= 3; number++){
    const file = path.join(ROOT, "assets", `ticket-${number}.webp`);
    const data = readFileSync(file);
    assert.equal(data.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(data.subarray(8, 12).toString("ascii"), "WEBP");
    assert.ok(statSync(file).size > 1000, `${file} is unexpectedly empty`);
    bytes.push(data.toString("base64"));
  }
  assert.equal(new Set(bytes).size, 3);
});

// the phone draws the ticket's art in the page's own unit. A full ticket's art is 44 (the pick, 20260926)
// in a 52 ticket, 4 clear above and below. A short ticket (a pinned one, a settled one, an answered question
// card) is 62 percent of that, so a fixed 44 stood out of it on both sides; its art takes the ticket's
// height less the same 8, as the board's does, so it keeps the same 4 clear
test("the phone's Omni art sits inside a full ticket and a short one, 4 clear above and below", () => {
  const css = [...source("m.html").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const decl: (selector: string) => string[] = selector => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(m => !m[1].trim().startsWith("@") && m[1].split(",").some(s => s.replace(/\s+/g, " ").trim() === selector))
    .flatMap(m => m[2].split(";").map(part => part.trim()).filter(part => part.startsWith("height:")))
    .map(part => part.slice("height:".length).replace(/\s+/g, " ").trim());
  const last: (selector: string) => string | undefined = selector => decl(selector).pop();
  // a length in the page's unit, or, for a percentage, the ticket's height less a length in the unit
  const units: (value: string, ticket: number) => number = (value, ticket) => {
    const plain = /^calc\((\d+(?:\.\d+)?) \* var\(--u\)(?: \* (\.\d+|\d+(?:\.\d+)?))?\)$/.exec(value);
    if (plain) return Number(plain[1]) * (plain[2] === undefined ? 1 : Number(plain[2]));
    const less = /^calc\(100% - (\d+(?:\.\d+)?) \* var\(--u\)\)$/.exec(value);
    assert.ok(less, `an unreadable height: ${value}`);
    return ticket - Number(less[1]);
  };
  const fullTicket = units(last(".trow")!, 0), shortTicket = units(last(".trow.short")!, 0);
  assert.equal(fullTicket, 52);
  assert.ok(Math.abs(shortTicket - 32.24) < 1e-9, "a short ticket is 62 percent of a full one");
  const base = last(".omni-art")!, onShort = last(".trow.short .omni-art");
  assert.equal(units(base, fullTicket), 44, "a full ticket keeps its 44");
  assert.equal(base, "calc(44 * var(--u))");
  for (const [name, ticket, art] of [["a full ticket", fullTicket, units(base, fullTicket)],
    ["a short ticket", shortTicket, units(onShort || base, shortTicket)]] as [string, number, number][]){
    const clear = (ticket - art) / 2;
    assert.ok(clear >= 4 - 1e-9, `${name}: the art is ${art} in a ticket of ${ticket}, ${clear} clear above and below, 4 needed`);
  }
});
