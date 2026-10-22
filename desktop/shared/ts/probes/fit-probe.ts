// fit: what the board's own fitting sees and chose (index.html:9636-9841). the card's
// max-height is lifted around the contentBounds reads and put back, exactly as
// fitStage does (index.html:9747-9753), because seatPagePill shortens the card
// (index.html:4750-4755). expectedWideScale is fitStage's wide-mode formula computed
// from these same readings (index.html:9741-9743, 9824)
(() => {
  try {
    const out: FitReading = {
      innerWidth, innerHeight, devicePixelRatio,
      stageScale: typeof stageScale === "number" ? stageScale : null,
      stageTx: typeof stageTx === "number" ? stageTx : null,
      stageTy: typeof stageTy === "number" ? stageTy : null,
      respMode: document.body ? (document.body.dataset.respMode || null) : null,
      stageBar: typeof STAGE_BAR === "number" ? STAGE_BAR : null,
      focus: typeof FOCUS === "undefined" ? null : !!FOCUS,
      displayModeFullscreen: matchMedia("(display-mode: fullscreen)").matches,
      frameLimits: null, all: null, leftMid: null, expectedWideScale: null,
    };
    if (typeof frameLimits === "function") out.frameLimits = frameLimits();
    if (typeof contentBounds === "function") {
      const card = document.querySelector("main");
      const saved = card ? card.style.maxHeight : "";
      if (card) card.style.maxHeight = "";
      try {
        out.all = contentBounds(typeof FIT_REGIONS === "undefined" ? undefined : FIT_REGIONS);
        out.leftMid = contentBounds(typeof LEFT_MID_REGIONS === "undefined" ? undefined : LEFT_MID_REGIONS);
      } finally {
        if (card) card.style.maxHeight = saved;
      }
    }
    if (out.frameLimits && out.all && out.stageBar !== null) {
      const availW = out.frameLimits.right - out.frameLimits.left;
      const availH = out.frameLimits.bottom - out.stageBar;
      out.expectedWideScale = Math.min(1, availW / out.all.right, availH / out.all.bottom);
    }
    return out;
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
})()
