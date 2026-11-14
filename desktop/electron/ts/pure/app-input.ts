// the app's own views, which the board page cannot see into, and the active minutes it
// keeps (app/card-logic.js, "the active minutes"): the terminal panel and the find bar
// are views of their own over the board window, so a key typed in either never reaches
// the page. The app tells the page that the person did something there with one plain
// event that carries nothing: not the key, not where, not which view. A real input in
// the view counts (a key, a press, a wheel or a touch), and the event goes at most once
// every ten seconds, which is all a page that reads an input's age in whole seconds
// needs. It is worked out here, with no electron in it, so it is tested alone
const FORWARD_EVERY_MS = 10000;
// the kinds of input event (webContents' input-event) that are the person touching,
// typing or scrolling; a pointer moving over the view or entering it is not
const INPUT_KINDS = ["keyDown", "rawKeyDown", "char", "mouseDown", "mouseWheel", "touchStart", "pointerDown",
                     "gestureScrollBegin"];

// a function to hand every input event of a view to: it calls tell() with nothing when
// the event is an input and none went in the last FORWARD_EVERY_MS. the clock is the
// monotonic one, so a Mac clock set back never holds the events up
function inputForwarder(tell: () => void, now: () => number = () => performance.now()) {
  let last = -Infinity;
  return (input: { type?: string } | null | undefined) => {
    if (!input || typeof input.type !== "string" || !INPUT_KINDS.includes(input.type)) return false;
    const at = now();
    if (at - last < FORWARD_EVERY_MS) return false;
    last = at;
    tell();
    return true;
  };
}

module.exports = { FORWARD_EVERY_MS, INPUT_KINDS, inputForwarder } satisfies Api;
export type Api = { FORWARD_EVERY_MS: typeof FORWARD_EVERY_MS; INPUT_KINDS: typeof INPUT_KINDS; inputForwarder: typeof inputForwarder };
