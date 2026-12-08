const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

// Source/VM checks only: no browser and no claim about native iPhone gestures.
// The override lets the same checks run against an old HTML snapshot.
const root = path.join(__dirname, "..");
const HTML = readFileSync(process.env.PWA_ZOOM_HTML || path.join(root, "m.html"), "utf8");
const inlineCSS = [...HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
const CSS = [inlineCSS, ...["card-tokens.css", "home-widgets.css"].map(file => readFileSync(path.join(root, file), "utf8"))]
  .join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selector, body]) => ({ selector: selector.trim(), body }));
const actions = rules.flatMap(rule => [...rule.body.matchAll(/(?:^|;)\s*touch-action\s*:\s*([^;]+)/g)]
  .map(([, value]) => ({ selector: rule.selector, value: value.trim() })));

// A local universal declaration gives each scroller its own value, including
// its blank area and future dynamic children. Check it is unconditional (at
// stylesheet depth zero), then reject conflicting declarations except the
// page surface under an open list. Its card flick must not start native panning;
// nested ticket scrollers retain their own policy. This is not browser layout.
// The Text size row of circles answers a drag along it, so it takes only the
// vertical pan and leaves a finger going up or down to the page (.textsize,
// card-tokens.css, 3e66aba2): it is one other declaration, and zooms nothing.
// A small notice (#noticelayer .notice, card-tokens.css, 310690283) takes none, since a finger
// on it pulls it away or flicks it off (card-logic.js): the browser may not pan or zoom under it.
function universalAction() {
  const css = inlineCSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const match = /(?:^|\})\s*\*\s*\{\s*touch-action\s*:\s*([^;}]+)\s*;?\s*\}/.exec(css);
  assert.ok(match, "every PWA element needs its own touch-action declaration");
  const before = css.slice(0, match.index + match[0].indexOf("*"));
  assert.equal([...before].reduce((n, c) => n + (c === "{" ? 1 : c === "}" ? -1 : 0), 0), 0,
    "the universal policy must apply outside media queries");
  for (const action of actions)
    assert.equal(action.value, action.selector === "body.listout #page" || action.selector === "#noticelayer .notice" ? "none" : action.selector === ".textsize" ? "pan-y" : "manipulation", action.selector);
  return match[1].trim();
}

// Include the actual overflow:auto/scroll selectors from the PWA and shared
// sheets, so adding a nested scroll boundary cannot silently escape this test.
const surfaces = new Set([
  "html", "body", "#page", "#pane", "#cards", "#empty", "#dock", "#settings",
  "#tickets", ".trow", "#projlist", "#scrim", "#loading", ".ask-card", "button", "input",
  ...rules.filter(r => /(?:^|;)\s*overflow(?:-[xy])?\s*:[^;]*\b(?:auto|scroll)\b/.test(r.body))
    .flatMap(r => r.selector.split(",").map(s => s.trim())),
]);
for (const surface of surfaces) {
  test(`PWA default touch-action is manipulation on ${surface}, without ancestor inheritance`, () => {
    assert.equal(universalAction(), "manipulation", surface);
  });
}

test("only the page under an open list, the Text size row and a small notice hold native panning back, and the covered reply cannot receive touches", () => {
  assert.deepEqual(actions.filter(action => action.value !== "manipulation"),
    [{ selector: "body.listout #page", value: "none" }, { selector: ".textsize", value: "pan-y" },
      { selector: "#noticelayer .notice", value: "none" }]);
  const blocked = rules.find(rule => rule.selector === "body.listout #pane, body.listout #pane *");
  assert.match(blocked!.body, /pointer-events:none !important/);
  assert.ok(rules.some(rule => rule.selector === ".tikpane" && /overflow-y:auto/.test(rule.body)),
    "ticket list panning ends at its native scroll container before reaching the page");
});

function gestureWorld() {
  const script = HTML.match(/<script id="page-zoom-guard">([\s\S]*?)<\/script>/);
  assert.ok(script, "the PWA needs its iOS pinch gesture guard");
  // after the curtain, which no script may hold up, and before the page's markup
  assert.ok(HTML.indexOf(script[0]) < HTML.indexOf('<div id="page">'), "install the guard before the page becomes interactive");
  const listeners: PhonePageZoomListener[] = [];
  vm.runInNewContext(script[1], {
    document: { addEventListener: (type: string, fn: (event: object) => void, options: AddEventListenerOptions) => listeners.push({ type, fn, options }) },
  });
  return { listeners, fire(type: string, event: object) { for (const listener of listeners) if (listener.type === type) listener.fn(event); } };
}

test("only gesturestart and gesturechange receive capturing, nonpassive pinch guards", () => {
  const { listeners } = gestureWorld();
  assert.deepEqual(listeners.map(l => l.type), ["gesturestart", "gesturechange"]);
  for (const { type, options } of listeners) {
    assert.equal(options.passive, false, type);
    assert.equal(options.capture, true, type);
  }
});

test("pinch open and pinch close cancel their defaults without stopping propagation", () => {
  const world = gestureWorld();
  for (const type of ["gesturestart", "gesturechange"]) {
    for (const scale of [0.5, 1, 2]) {
      const event: Event & { scale?: number } = new Event(type, { cancelable: true, bubbles: true });
      event.scale = scale;
      event.stopPropagation = event.stopImmediatePropagation = () => assert.fail("keep other handlers reachable");
      world.fire(type, event);
      assert.equal(event.defaultPrevented, true, `${type} at scale ${scale}`);
    }
    world.fire(type, { cancelable: false, preventDefault: () => assert.fail("cannot cancel this event") });
  }
});

test("the guard leaves single-finger touches, two ticket clicks and other controls alone", () => {
  const world = gestureWorld();
  for (const type of ["touchstart", "touchmove", "touchend", "click", "click", "pointerdown", "input", "keydown"]) {
    const event = new Event(type, { cancelable: true, bubbles: true });
    world.fire(type, event);
    assert.equal(event.defaultPrevented, false, type);
  }
});

// iOS zooms the page in when a text field set under 16px takes the caret, by
// 16 over its size, capped by the page's own maximum-scale (WebKit's
// _zoomToFocusRect reads maximumScaleFactorIgnoringAlwaysScalable, which a
// pinch's override leaves alone). A field in a page in the magic box counts,
// since the zoom is the phone page's and never the frame's, so the cap is on
// the phone page itself. The rest of the line stays as it was
test("the phone page caps iOS's zoom to a tapped field at its own size, the rest of its viewport line kept", () => {
  const meta = /<meta name="viewport" content="([^"]*)">/.exec(HTML);
  assert.ok(meta, "the phone page has no viewport line");
  assert.ok(HTML.indexOf(meta[0]) < HTML.indexOf("</head>"), "the viewport line is in the head");
  const parts = meta[1].split(",").map(part => part.trim());
  assert.deepEqual(parts, ["width=device-width", "initial-scale=1", "maximum-scale=1", "viewport-fit=cover",
    "interactive-widget=resizes-content"]);
  assert.doesNotMatch(meta[1], /user-scalable|minimum-scale/);
});
