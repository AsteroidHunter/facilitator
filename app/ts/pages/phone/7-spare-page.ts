
// the spare page. a back swipe from the phone's left edge is the browser's own and
// no page can stop it: it leaves the board for whatever is behind it. so the board
// writes a second entry for itself, the same address, and the swipe lands on the
// first and stays. the browser skips an entry written without a tap in the last
// ten seconds (and the one under it too), so the copy is only written in a tap.
// a landing writes it again at once, while the swipe's own lift still counts as a
// tap; when it does not, the page steps forward onto the copy it came back from,
// which was written in a tap and needs none to step onto. any touch while the copy
// is missing writes it. a board alone in its window, or inside the Mac, has
// nothing to go back to and writes none
if (parent === window) {
  const onSpare = () => history.state?.phonePage === "spare";
  // a tap now or in the last few seconds; a browser that cannot say is believed
  const tapped = () => navigator.userActivation?.isActive !== false;
  const writeSpare = () => {
    history.scrollRestoration = "manual";   // stepping between the two moves nothing
    history.replaceState({ phonePage: "board" }, "", location.href);
    history.pushState({ phonePage: "spare" }, "", location.href);
  };
  let touched = false;
  addEventListener("touchstart", () => { touched = true; }, { capture: true, passive: true });
  for (const type of ["touchend", "click"])
    addEventListener(type, () => {
      if (touched && !onSpare() && history.length > 1 && tapped()) writeSpare();
    }, { capture: true, passive: true });
  addEventListener("popstate", e => {
    if (e.state?.phonePage === "spare") return;
    if (tapped()) writeSpare();
    else history.forward();
  });
}
