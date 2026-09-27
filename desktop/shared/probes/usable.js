// usable: the board has painted, the way tests/resp-harness.cjs:192-193 waits for it.
// exactly true or false; a page name that does not exist yet reads as false, because
// the apps run this from the commit, before the page's scripts have run
(() => {
  try {
    if (!document.body || !document.body.classList.contains("layout-ready")) return false;
    if (typeof lastState === "undefined" || !lastState) return false;
    const stage = document.getElementById("stage");
    if (!stage) return false;
    return getComputedStyle(stage).visibility === "visible";
  } catch (e) {
    return false;
  }
})()
