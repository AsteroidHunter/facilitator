// frames: installs once a requestAnimationFrame recorder and returns, since it was
// installed and while the page is visible, how many frame gaps ran over 50, 100 and
// 250 ms (root J7). the desktop page reports only timers more than two seconds late
// (card-report.js:19, 150-157), so a frozen frame is counted here or nowhere. a gap
// across a hidden spell is not a frame and is not counted
(() => {
  try {
    const g = (window.__facilitatorProbes = window.__facilitatorProbes || {});
    if (!g.frames) {
      const f: ProbeFrames = (g.frames = { installedAt: Date.now(), frames: 0, over50: 0, over100: 0, over250: 0,
                              longest: 0, visibleMs: 0, last: null });
      const step: FrameRequestCallback = t => {
        if (document.visibilityState === "visible") {
          if (f.last !== null) {
            const gap = t - f.last;
            f.frames += 1;
            f.visibleMs += gap;
            if (gap > 50) f.over50 += 1;
            if (gap > 100) f.over100 += 1;
            if (gap > 250) f.over250 += 1;
            if (gap > f.longest) f.longest = gap;
          }
          f.last = t;
        } else {
          f.last = null;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      document.addEventListener("visibilitychange", () => { f.last = null; });
    }
    const f = g.frames;
    return { installedAt: f.installedAt, frames: f.frames, over50: f.over50, over100: f.over100,
             over250: f.over250, longestMs: Math.round(f.longest), visibleMs: Math.round(f.visibleMs) };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
})()
