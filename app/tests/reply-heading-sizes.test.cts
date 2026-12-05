const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");

// A heading in a card's words is sized off the card's title and never off the
// words round it, so it stays clearly smaller than the title on the Mac and on
// the phone. The shared sheet sizes each level as a share of --title-size, never
// under the words' own size; each page names the title's size beside its title
// rule and its own shares, the phone apart from the Mac. No browser: the sheets
// are read as text and the sizes are worked out from their numbers.
const ROOT = path.join(__dirname, "..");
const strip: (text: string) => string = text => text.replace(/\/\*[\s\S]*?\*\//g, "");
// a page's own sheets, the text of its <style> blocks
const styles: (file: string) => string = file => [...readFileSync(path.join(ROOT, file), "utf8")
  .matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => strip(m[1])).join("\n");
const SHEET = strip(readFileSync(path.join(ROOT, "card-tokens.css"), "utf8"));
const MAC = styles("index.html");
const PHONE = styles("m.html");
const ONBOARDING = styles("onboarding.html");

type Decls = Record<string, string>;
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({
  sel: sel.trim(),
  decls: Object.fromEntries(body.split(";").map(d => d.split(/:(.*)/s))
    .filter(d => d[1] !== undefined).map(([k, v]) => [k.trim(), v.trim()])) as Decls,
}));
const rule = (css: string, selector: string) => {
  const found = rules(css).filter(r => r.sel === selector);
  assert.equal(found.length, 1, `one rule for ${selector}`);
  return found[0].decls;
};
// the one rule on a page that names the title's size, and its shares
const named = (css: string, selector: string) => {
  const found = rules(css).filter(r => "--title-size" in r.decls && r.sel === selector);
  assert.equal(found.length, 1, `one rule naming the title's size on ${selector}`);
  const d = found[0].decls;
  return { title: d["--title-size"], h1: Number(d["--md-h1"]), h2: Number(d["--md-h2"]), h3: Number(d["--md-h3"]) };
};
// the size a font shorthand gives: what stands before its "/"
const fontSize = (font: string) => {
  const m = font.match(/^\d+\s+([^/]+?)\/.+ var\(--inter\)$/);
  assert.ok(m, `no size in ${font}`);
  return m[1];
};
// "calc(27px * var(--ts))", "calc(21.6 * var(--u) * var(--ts))" or "15px": its pixels at a text size of 1
// the title's pixels are the shared sheet's token (--card-title-px), which the Mac and the onboarding read
const TITLE_PX = SHEET.match(/--card-title-px:\s*([\d.]+px)/)![1];
const pixels = (size: string) => {
  size = size.replace("var(--card-title-px)", TITLE_PX);
  const m = size.match(/^(?:calc\(\s*)?([\d.]+)(?:px)?\b/);
  assert.ok(m, `no pixels in ${size}`);
  return parseFloat(m[1]);
};

test("the shared sheet sizes each heading level off the title and never under its words", () => {
  assert.equal(rule(SHEET, ".cardmd h1")["font-size"], "max(1em, var(--title-size) * var(--md-h1))");
  assert.equal(rule(SHEET, ".cardmd h2")["font-size"], "max(1em, var(--title-size) * var(--md-h2))");
  assert.equal(rule(SHEET, ".cardmd h3")["font-size"], "max(1em, var(--title-size) * var(--md-h3))");
  assert.equal(rule(SHEET, ".cardmd h4, .cardmd h5, .cardmd h6")["font-size"], "1em");
  // no other rule in the sheet or on a page gives a heading in card words a size of its own
  const sized = new Set([".cardmd h1", ".cardmd h2", ".cardmd h3", ".cardmd h4, .cardmd h5, .cardmd h6"]);
  for (const [name, css] of [["sheet", SHEET], ["Mac", MAC], ["phone", PHONE], ["onboarding", ONBOARDING]]) {
    const others = rules(css).filter(r => /\.cardmd\b[^,]*\bh[1-6]\b/.test(r.sel))
      .filter(r => "font-size" in r.decls || "font" in r.decls)
      .filter(r => !(css === SHEET && sized.has(r.sel)));
    assert.deepEqual(others.map(r => r.sel), [], name);
  }
});

// each page's open card: the title's size as its rule draws it, the words' size,
// and the shares the page names
// a size written as var(--reply-size) is the one the page names on its root
const settled = (css: string, size: string) => size === "var(--reply-size)" ? css.match(/--reply-size:\s*([^;}]+)/)![1].trim() : size;
const PAGES = {
  mac: {
    named: named(MAC, ":root"),
    title: fontSize(rule(MAC, "body.focus .box.sel .title").font),
    words: settled(MAC, rule(MAC, "body.focus .box.sel .reply")["font-size"]),
  },
  phone: {
    named: named(PHONE, ":root, #page, #projmenu"),
    title: fontSize(rule(PHONE, ".title").font),
    words: settled(PHONE, rule(PHONE, ".reply")["font-size"]),
  },
  onboarding: {
    named: named(ONBOARDING, ":root"),
    title: fontSize(rule(ONBOARDING, "body.focus .box.sel .title").font),
    words: settled(ONBOARDING, rule(ONBOARDING, "body.focus .box.sel .reply")["font-size"]),
  },
};

test("each page names its title's size as the title's own rule draws it", () => {
  for (const [name, page] of Object.entries(PAGES)) assert.equal(page.named.title, page.title, name);
  assert.equal(PAGES.mac.title, "calc(var(--card-title-px) * var(--ts))");
  assert.equal(PAGES.phone.title, "calc(21.6 * var(--u) * var(--ts))");
  // the phone's unit is set on #page and #projmenu, so the size is named on each of them
  assert.match(PHONE, /#page, #projmenu\{\s*--u:calc\(1px \* var\(--rest\)\)/);
  // the small card's title is its own, and its headings are sized off it
  assert.equal(named(MAC, "#magic2").title, fontSize(rule(MAC, "#magic2 .mtitle").font));
  // the onboarding draws the Mac's card and takes the Mac's shares and the Mac's title, both from the
  // shared sheet's token (its Tab hint, a 10px drop to the middle of a 33.75px line, is set against that)
  const { title: macTitle, ...macShares } = PAGES.mac.named;
  const { title: onboardingTitle, ...onboardingShares } = PAGES.onboarding.named;
  assert.deepEqual(onboardingShares, macShares);
  assert.equal(onboardingTitle, macTitle);
  assert.equal(pixels(onboardingTitle), 27);
  assert.equal(pixels(macTitle), 27);
});

test("every heading is clearly smaller than the title, and the top two stand above the words", () => {
  for (const [name, page] of Object.entries(PAGES)) {
    const title = pixels(page.title), words = pixels(page.words);
    const { h1, h2, h3 } = page.named;
    assert.ok(h1 > h2 && h2 > h3, `${name}: each level under the one before`);
    for (const [level, share] of [["h1", h1], ["h2", h2], ["h3", h3], ["h4", 0]] as const) {
      const size = Math.max(words, share * title);
      assert.ok(size <= 0.85 * title, `${name} ${level}: ${size}px against a ${title}px title`);
      assert.ok(size >= words, `${name} ${level}: never under the words' ${words}px`);
    }
    assert.ok(h1 * title > words && h2 * title > words, `${name}: an h1 and an h2 are larger than the words`);
  }
});

test("the phone's shares are its own: its words stand nearer its title than the Mac's do", () => {
  const share = (page: typeof PAGES.mac) => pixels(page.words) / pixels(page.title);
  assert.ok(share(PAGES.phone) > share(PAGES.mac));
  assert.notDeepEqual([PAGES.phone.named.h1, PAGES.phone.named.h2], [PAGES.mac.named.h1, PAGES.mac.named.h2]);
  // the Mac's shares on the phone would put an h2 at the words' own size
  assert.ok(PAGES.mac.named.h2 * pixels(PAGES.phone.title) <= pixels(PAGES.phone.words));
});
