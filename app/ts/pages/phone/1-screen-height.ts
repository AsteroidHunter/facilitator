
  // The one length the sheet cannot work out for itself on the first frames of a
  // cold installed open: how tall the screen is. The engine reports neither the
  // safe area nor the whole screen until it has settled, so everything it can
  // resolve until then is the shorter box it first offered, and a curtain
  // measured by any of it is drawn short with its globe high. The screen's own
  // height is known from the start and never settles. It stands here, after the
  // curtain and before anything is laid out, so the curtain still needs no
  // script to exist and the sheet keeps its own fallback if this never runs. A
  // browser tab is left alone: it has no curtain, and the offered box is the
  // right answer there.
  if (navigator.standalone) {
    document.documentElement.style.setProperty("--screen-h", screen.height + "px");
  }
