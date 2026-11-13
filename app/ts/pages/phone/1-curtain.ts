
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

  // THE GLOBE'S FACE. The strip in the curtain is the world as a flat map, and a
  // ball shows the same half world with its sides squeezed toward the rim and its
  // middle a little larger. The face is that picture: a canvas over the strip,
  // each of its pixels taken from the strip 77 percent of the way from the flat
  // map to the ball. The strip stays, laid out and turned by the
  // sheet as before, as the face's coastline, colour and clock, and is hidden
  // while the face is drawn, so a browser this cannot run in still shows a globe,
  // flat. This script is the same on the phone (m.html) and the Mac board
  // (index.html).
  //
  // The face is drawn on a thread of its own, a worker that holds the canvas, so
  // the globe keeps turning while the page's own thread is busy, as the sheet's
  // turn did. The worker's code is written here and handed to it as text, so the
  // curtain still fetches nothing.
  //
  // It is drawn rather than filtered. The curve was a displacement filter over
  // the strip, and WebKit, the iPhone's engine, applies such a filter only to
  // what is painted in the filtered box itself. The turning strip is drawn apart
  // from that box, so on the iPhone it showed flat.
  (() => {
    const curtain = document.getElementById("loading");
    const globe = curtain?.querySelector(".globe");
    const earth = curtain?.querySelector(".earth");
    const coast = curtain?.querySelector(".coast");
    const land = document.getElementById("land")?.getAttribute("d");
    if (!curtain || !globe || !earth || !coast || !land ||
        typeof OffscreenCanvas !== "function" || typeof Worker !== "function") return;
    let face: HTMLCanvasElement | null = null, worker: Worker | null = null, address = "", broken = false;
    const now = () => performance.timeOrigin + performance.now();
    // the sheet's turn: ld-spin on the strip, which a failed reading pauses (.down)
    const spin = () => earth.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === "ld-spin");
    const turning = () => spin()?.playState === "running";
    const turn = (): GlobeTurn => {
      const timing = spin()?.effect?.getComputedTiming();
      return { progress: Number(timing?.progress) || 0, duration: Number(timing?.duration) || 5200,
               running: turning(), at: now() };
    };
    const look = (canvas: HTMLCanvasElement): GlobeLook => {
      const ratio = devicePixelRatio || 1, style = getComputedStyle(coast);
      return { side: Math.round(canvas.getBoundingClientRect().width * ratio),
               stroke: (parseFloat(style.strokeWidth) || 1) * ratio, colour: style.stroke };
    };
    const start = () => {
      face = document.createElement("canvas");
      face.className = "face";
      globe.append(face);
      try {
        const offscreen = face.transferControlToOffscreen();
        address = URL.createObjectURL(new Blob(["(" + String(faceWorker) + ")()"], { type: "text/javascript" }));
        worker = new Worker(address);
        worker.onerror = fail;
        const first: GlobeMessage = { canvas: offscreen, land, look: look(face), turn: turn() };
        worker.postMessage(first, [offscreen]);
        globe.classList.add("round");
      } catch {
        fail();
      }
    };
    const stop = () => {
      worker?.terminate();
      worker = null;
      if (address) URL.revokeObjectURL(address);
      address = "";
      face?.remove();
      face = null;
      globe.classList.remove("round");
    };
    // a face that could not be drawn leaves the flat strip for good
    const fail = () => {
      broken = true;
      stop();
    };
    // the face is drawn while the globe is on screen: from here, again each time
    // the curtain comes back (the board puts it up once more as the onboarding
    // ends), at its new size when the window changes, and it ends with the curtain
    const check = () => {
      if (broken) return;
      if (!curtain.isConnected || !globe.getBoundingClientRect().width) stop();
      else if (!worker || !face) start();
      else worker.postMessage({ look: look(face) } satisfies GlobeMessage);
    };
    let connected = curtain.isConnected;
    new MutationObserver(() => {
      if (curtain.isConnected === connected) return;
      connected = curtain.isConnected;
      check();
    }).observe(document.body, { childList: true });
    new ResizeObserver(check).observe(globe);
    // the stop and the red of a failed reading, and the turn again after it
    new MutationObserver(() => {
      if (worker && face) worker.postMessage({ look: look(face), turn: { running: turning(), at: now() } } satisfies GlobeMessage);
    }).observe(curtain, { attributes: true, attributeFilter: ["class"] });
    check();

    // the face's own thread. it is handed the canvas, the coastline, how the face
    // looks and where the turn is, and draws every frame itself from then on
    function faceWorker(){
      const CURVE = 0.77;   // of the way from the flat strip to the ball
      let canvas: OffscreenCanvas | null = null, pen: OffscreenCanvasRenderingContext2D | null = null;
      let shape: Path2D | null = null, picture: ImageData | null = null;
      let side = 0, stroke = 0, colour = "";
      // one world of the strip, two sides wide and one high: how much ink each pixel holds
      let ink = new Uint8ClampedArray(0);
      // where on that world each pixel of the face comes from, in its pixels
      let fromX = new Float32Array(0), fromY = new Float32Array(0);
      // the turn: how far round it was at since, out of 1, and whether it goes on from there
      let progress = 0, since = 0, duration = 5200, running = false, asked = false;
      const turned = (time: number) => running ? (progress + (time - since) / duration) % 1 : progress;
      function lay(look: GlobeLook){
        if (!canvas || !pen || !shape || look.side < 1) return;
        if (look.side !== side || look.stroke !== stroke){
          side = look.side;
          stroke = look.stroke;
          canvas.width = canvas.height = side;
          // the strip's coastline at the face's own scale, its line as wide on the
          // screen as the sheet sets it, and a world each side of it as well, so a
          // line crossing the seam is whole on both sides
          const wide = side * 2, scale = side / 400;
          const strip = new OffscreenCanvas(wide, side).getContext("2d");
          if (!strip) return;
          strip.lineWidth = stroke / scale;
          strip.miterLimit = 4;
          for (const shift of [-800, 0, 800]){
            strip.setTransform(scale, 0, 0, scale, shift * scale, 0);
            strip.stroke(shape);
          }
          const rgba = strip.getImageData(0, 0, wide, side).data;
          ink = new Uint8ClampedArray(wide * side);
          for (let k = 0; k < ink.length; k++) ink[k] = rgba[k * 4 + 3];
          // a spot at (x, y) on the face, in radii from its centre, shows the
          // longitude asin(x / cos(lat)) and the latitude asin(y) of the half world
          // facing out; it is taken from CURVE of the way from the strip's own (x, y)
          // to that place, and the rim, the circle's edge and beyond, is not moved
          fromX = new Float32Array(side * side);
          fromY = new Float32Array(side * side);
          for (let j = 0; j < side; j++) for (let i = 0; i < side; i++){
            const x = (i + 0.5) / side * 2 - 1, y = (j + 0.5) / side * 2 - 1;
            let fx = x, fy = y;
            if (x * x + y * y < 1){
              fx += CURVE * (2 / Math.PI * Math.asin(Math.min(1, Math.max(-1, x / Math.sqrt(1 - y * y)))) - x);
              fy += CURVE * (2 / Math.PI * Math.asin(y) - y);
            }
            fromX[j * side + i] = (fx + 1) / 2 * side - 0.5;
            fromY[j * side + i] = (fy + 1) / 2 * side - 0.5;
          }
          picture = pen.createImageData(side, side);
          colour = "";
        }
        if (picture && look.colour !== colour){
          colour = look.colour;
          pen.fillStyle = colour;
          const hex = /^#([0-9a-f]{6})$/i.exec(String(pen.fillStyle));
          const rgb = hex ? parseInt(hex[1], 16) : 0;
          const data = picture.data;
          for (let k = 0; k < data.length; k += 4){
            data[k] = rgb >> 16;
            data[k + 1] = rgb >> 8 & 255;
            data[k + 2] = rgb & 255;
          }
        }
      }
      // one frame: the sheet slides the strip from half its width to the left back to
      // where it started, so a spot of the face shows the strip's own spot plus
      // what is left of the turn in worlds, read between the strip's four nearest pixels
      function draw(){
        if (!pen || !picture) return;
        const wide = side * 2, shift = wide * (1 - turned(performance.timeOrigin + performance.now()));
        const data = picture.data;
        for (let k = 0, n = side * side; k < n; k++){
          let u = fromX[k] + shift;
          u -= Math.floor(u / wide) * wide;
          const v = Math.max(0, fromY[k]);
          const u0 = Math.floor(u), u1 = u0 + 1 < wide ? u0 + 1 : 0, du = u - u0;
          const v0 = Math.floor(v), v1 = v0 + 1 < side ? v0 + 1 : v0, dv = v - v0;
          const top = ink[v0 * wide + u0] + (ink[v0 * wide + u1] - ink[v0 * wide + u0]) * du;
          const bottom = ink[v1 * wide + u0] + (ink[v1 * wide + u1] - ink[v1 * wide + u0]) * du;
          data[k * 4 + 3] = top + (bottom - top) * dv;
        }
        pen.putImageData(picture, 0, 0);
      }
      function frame(){
        asked = false;
        draw();
        if (running) ask();
      }
      function ask(){
        if (asked) return;
        asked = true;
        requestAnimationFrame(frame);
      }
      onmessage = (event: MessageEvent<GlobeMessage>) => {
        const said = event.data;
        if (said.canvas && said.land){
          canvas = said.canvas;
          pen = canvas.getContext("2d");
          shape = new Path2D(said.land);
        }
        if (said.turn){
          // the first message says where the sheet's turn is; a change of state
          // goes on from where this thread has it, so the face never jumps
          progress = said.turn.progress ?? turned(said.turn.at);
          duration = said.turn.duration ?? duration;
          since = said.turn.at;
          running = said.turn.running;
        }
        if (said.look) lay(said.look);
        draw();
        if (running) ask();
      };
    }
  })();
