// step 4.14: the floor, chrome's zoom steps, the window's saved place, and the
// board window's options
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { floorFor, insideWorkArea, FLOOR_W, FLOOR_H }: import("../../ts/pure/floor").Api = require("../../src/pure/floor");
const { zoomStep, ZOOM_STEPS }: import("../../ts/pure/zoom").Api = require("../../src/pure/zoom");
const { parseState, serializeState, chooseBounds }: import("../../ts/pure/window-state").Api = require("../../src/pure/window-state");
const { boardWindowOptions, popupOptions, PAPER }: import("../../ts/pure/window-options").Api = require("../../src/pure/window-options");

const close = (a: number, b: number) => Math.abs(a - b) < 0.001;

test("the floor is 500 x 964, capped to the work area less the title bar", () => {
  assert.equal(FLOOR_W, 500);
  assert.equal(FLOOR_H, 964);
  const cases: [{ width: number; height: number }, number, Size][] = [
    // work area, title bar, content floor
    [{ width: 1512, height: 945 }, 28, { w: 500, h: 917 }],
    [{ width: 1512, height: 945 }, 32, { w: 500, h: 913 }],
    [{ width: 2560, height: 1415 }, 28, { w: 500, h: 964 }],
    [{ width: 2560, height: 1415 }, 32, { w: 500, h: 964 }],
    [{ width: 1080, height: 1890 }, 28, { w: 500, h: 964 }],
    [{ width: 1080, height: 1890 }, 32, { w: 500, h: 964 }],
    [{ width: 1024, height: 700 }, 28, { w: 500, h: 672 }],
    [{ width: 1024, height: 700 }, 32, { w: 500, h: 668 }],
    [{ width: 900, height: 700 }, 28, { w: 500, h: 672 }],
    [{ width: 480, height: 700 }, 28, { w: 480, h: 672 }],
  ];
  for (const [area, bar, want] of cases) {
    const f = floorFor(area as Rect, { w: 0, h: bar });
    assert.deepEqual(f.content, want, JSON.stringify(area) + " " + bar);
    assert.deepEqual(f.window, { w: want.w, h: want.h + bar });
    assert.ok(f.content.w <= 500);
  }
});

test("a window is moved back inside a work area without growing", () => {
  const wa = { x: 0, y: 25, width: 1512, height: 945 };
  assert.deepEqual(insideWorkArea({ x: 1400, y: 900, width: 1000, height: 800 }, wa), { x: 512, y: 170, width: 1000, height: 800 });
  assert.deepEqual(insideWorkArea({ x: -50, y: 0, width: 3000, height: 2000 }, wa), { x: 0, y: 25, width: 1512, height: 945 });
});

test("zoom steps through chrome's list", () => {
  assert.equal(ZOOM_STEPS.length, 17);
  assert.ok(close(zoomStep(1, 1), 1.1));
  assert.ok(close(zoomStep(zoomStep(1, 1), 1), 1.25));
  assert.ok(close(zoomStep(1, -1), 0.9));
  assert.equal(zoomStep(5, 1), 5);
  assert.equal(zoomStep(0.25, -1), 0.25);
  assert.ok(close(zoomStep(1.05, 1), 1.1));
  assert.ok(close(zoomStep(1.05, -1), 1));
  assert.equal(zoomStep(3.7, 0), 1);
  assert.ok(close(zoomStep(0.5, 1), 2 / 3));
  assert.ok(close(zoomStep(1.1 + 0.0004, 1), 1.25), "within the epsilon a factor is on its step");
});

test("the first launch fills the work area under the pointer; a later one restores", () => {
  const areas = [{ x: 0, y: 25, width: 1512, height: 945 }, { x: 1512, y: 0, width: 2560, height: 1415 }];
  const first = chooseBounds(null, areas, areas[1]);
  assert.deepEqual(first, { bounds: { x: 1512, y: 0, width: 2560, height: 1415 }, fullScreen: false, restored: false });
  const saved = parseState(serializeState({ x: 100, y: 100, width: 1200, height: 800 }, false));
  assert.deepEqual(chooseBounds(saved, areas, areas[1]), {
    bounds: { x: 100, y: 100, width: 1200, height: 800 }, fullScreen: false, restored: true });
});

test("saved bounds that stick out are moved inside; off-screen ones are dropped", () => {
  const areas = [{ x: 0, y: 25, width: 1512, height: 945 }];
  const sticking = parseState(serializeState({ x: 1000, y: 500, width: 1200, height: 900 }, false));
  const moved = chooseBounds(sticking, areas, areas[0]);
  assert.equal(moved.restored, true);
  assert.deepEqual(moved.bounds, { x: 312, y: 70, width: 1200, height: 900 });
  const gone = parseState(serializeState({ x: 5000, y: 5000, width: 1200, height: 900 }, false));
  assert.equal(chooseBounds(gone, areas, areas[0]).restored, false);
  const sliver = parseState(serializeState({ x: 1400, y: 100, width: 1000, height: 900 }, false));
  assert.equal(chooseBounds(sliver, areas, areas[0]).restored, false, "less than 200 x 200 points on screen");
});

test("app_fullscreen opens only a launch with no saved place in full screen", () => {
  const areas = [{ x: 0, y: 25, width: 1512, height: 945 }];
  assert.equal(chooseBounds(null, areas, areas[0], true).fullScreen, true);
  assert.equal(chooseBounds(null, areas, areas[0], false).fullScreen, false);
  assert.equal(chooseBounds(null, areas, areas[0]).fullScreen, false);
  const windowed = parseState(serializeState({ x: 100, y: 100, width: 1200, height: 800 }, false));
  assert.equal(chooseBounds(windowed, areas, areas[0], true).fullScreen, false, "a saved window keeps its own choice");
});

test("a saved full screen is restored; a bad state file is ignored", () => {
  const areas = [{ x: 0, y: 25, width: 1512, height: 945 }];
  const full = parseState(serializeState({ x: 0, y: 25, width: 1512, height: 945 }, true));
  assert.equal(chooseBounds(full, areas, areas[0]).fullScreen, true);
  assert.equal(parseState("not json"), null);
  assert.equal(parseState('{"bounds": {"x": 1}}'), null);
  assert.equal(parseState('{"bounds": {"x": 0, "y": 0, "width": -5, "height": 10}}'), null);
});

test("the board window is sandboxed, isolated, without node, with its one preload, throttled, and drops never navigate", () => {
  const o = boardWindowOptions({ x: 1, y: 2, width: 3, height: 4 }, "Facilitator", "/app/src/board/board-preload.js");
  assert.equal(o.show, false);
  assert.equal(o.backgroundColor, PAPER);
  assert.equal(o.backgroundColor, "#F5F4F1");
  assert.equal(o.fullscreenable, true);
  const w = o.webPreferences!;
  assert.equal(w.sandbox, true);
  assert.equal(w.contextIsolation, true);
  assert.equal(w.nodeIntegration, false);
  assert.equal(w.preload, "/app/src/board/board-preload.js");
  assert.equal(w.backgroundThrottling, true);
  assert.equal(w.navigateOnDragDrop, false);
  assert.equal(o.tabbingIdentifier, undefined);
  assert.equal(o.titleBarStyle, undefined);
  assert.equal(o.minWidth, undefined);
  const p = popupOptions("parent" as unknown as Electron.BrowserWindow);
  assert.equal(p.parent, "parent");
  assert.equal(p.show, true);
  assert.equal(popupOptions("parent" as unknown as Electron.BrowserWindow, true).show, false, "a background run's popup is shown without activating");
  assert.equal(p.webPreferences!.sandbox, true);
  assert.equal(p.webPreferences!.nodeIntegration, false);
  assert.equal(p.webPreferences!.preload, undefined);
});
