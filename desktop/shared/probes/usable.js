// usable: the board has painted, the way app/tests/resp-harness.cjs waits for it, and
// what it shows is on screen: the stage, or the home page or a blank page, which hide
// the stage while they are open (app/index.html, body.focus.home and .pageblank).
// exactly true or false; a page name that does not exist yet reads as false, because
// the apps run this from the commit, before the page's scripts have run
(() => {
  try {
    const body = document.body;
    if (!body || !body.classList.contains("layout-ready")) return false;
    if (typeof lastState === "undefined" || !lastState) return false;
    if (body.classList.contains("home") || body.classList.contains("pageblank")) return true;
    const stage = document.getElementById("stage");
    if (!stage) return false;
    return getComputedStyle(stage).visibility === "visible";
  } catch (e) {
    return false;
  }
})()
