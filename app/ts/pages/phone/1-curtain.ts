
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

  // THE GLOBE'S FACE. The face is the world as a ball, drawn on a canvas in the
  // globe. Every point of the coastline is put on a sphere and the sphere is seen
  // straight on (an orthographic projection), so only the half facing out shows,
  // the far half is hidden, and a line going round the back is cut where it meets
  // the rim. The ball turns on an axis tilted as the Earth's is in its orbit: 17.12
  // degrees from upright, leaning 59 degrees of the way from sideways toward the
  // viewer. It is lit from the upper left, so its rim greys, to 32 of 100 where
  // it is turned furthest from the light, and the coastline thins toward the rim
  // in five steps by depth, to 0.44 of its width in the step nearest the rim.
  // The circle round it is as thick as that nearest step. The coastline is read
  // from the curtain's markup, which holds it as data and never draws it, and its
  // stroke gives the face its line width and colour. This script is the same on the
  // phone (m.html) and the Mac board (index.html).
  //
  // The face is drawn twice over, by one drawing. The page draws it itself the
  // moment this script runs, which puts the ball in the first paint that has the
  // curtain, and goes on drawing it a frame at a time. Then a thread of its own, a
  // worker that holds a second canvas over the first, draws the same face, so the
  // globe keeps turning while the page's own thread is busy. When the worker says
  // it has drawn, the page stops drawing; the worker's face is opaque inside the
  // circle and hides the page's. A worker that is refused or fails is dropped, and
  // the page goes on drawing the ball itself, so the ball is never a flat map. A
  // phone that can draw on no canvas at all keeps the ring the sheet gives the
  // globe. The worker's code is written here and handed to it as text, so the
  // curtain still fetches nothing.
  //
  // It is drawn rather than filtered. A displacement filter over a strip of the
  // map was tried first, and WebKit, the iPhone's engine, applies such a filter
  // only to what is painted in the filtered box itself. The turning strip was
  // drawn apart from that box, so on the iPhone it showed flat.
  (() => {
    const curtain = document.getElementById("loading");
    const globe = curtain?.querySelector(".globe");
    const coast = curtain?.querySelector(".coast");
    const land = document.getElementById("land")?.getAttribute("d");
    if (!curtain || !globe || !coast || !land) return;
    // the page's own drawing, and the thread's: each with its canvas
    let page: HTMLCanvasElement | null = null, hear: ((said: GlobeMessage) => void) | null = null;
    let face: HTMLCanvasElement | null = null, worker: Worker | null = null, address = "";
    // a thread that has drawn its first frame, one that was refused or failed (and is
    // not asked again), and a phone with no canvas to draw on
    let drawn = false, refused = false, blind = false;
    const now = () => performance.timeOrigin + performance.now();
    // the turn: one revolution in TURN_MS, going on from where it was, and stopped while
    // a reading has failed (.down). its clock is kept here and handed on to the drawing.
    // it starts where the clock puts it, so every globe on one computer faces the same
    // way at the same moment: the Mac app's start page and the board page under it show
    // one face, and the one that takes over goes on from it without a jump
    const TURN_MS = 5200;
    let since = now(), spun = (since / TURN_MS) % 1, going = !curtain.classList.contains("down");
    const turned = () => going ? (spun + (now() - since) / TURN_MS) % 1 : spun;
    const turn = (): GlobeTurn => ({ progress: turned(), duration: TURN_MS, running: going, at: now() });
    const look = (canvas: HTMLCanvasElement): GlobeLook => {
      const ratio = devicePixelRatio || 1, style = getComputedStyle(coast);
      return { side: Math.round(canvas.getBoundingClientRect().width * ratio),
               stroke: (parseFloat(style.strokeWidth) || 1) * ratio, colour: style.stroke };
    };
    // a message to whoever is drawing: the thread, and the page while it has not been
    // told the thread has drawn
    const tell = (said: GlobeMessage) => {
      worker?.postMessage(said);
      if (hear && !drawn) hear(said);
    };
    // the page draws the ball now, on a canvas of its own: the first frame is drawn here
    // and then, so the first paint that holds the curtain holds the ball
    const paint = () => {
      page = document.createElement("canvas");
      page.className = "face";
      globe.append(page);
      // the face draws its own circle, so the sheet's comes off (.round) before the
      // face is measured, and the face is the whole globe
      globe.classList.add("round");
      try {
        hear = faceWorker(true)!;
        hear({ canvas: page, land, look: look(page), turn: turn() });
      } catch {
        // nothing to draw on: the ring stays
        blind = true;
        unpaint();
      }
    };
    // the page's drawing ends with its canvas: its turn stops, so no frame is asked for after
    const unpaint = () => {
      try { hear?.({ turn: { running: false, at: now() } }); } catch {}
      hear = null;
      page?.remove();
      page = null;
      globe.classList.remove("round");
    };
    // the thread takes over: a canvas of its own over the page's, handed to it with the
    // coastline, how the face looks and where the turn is
    const hand = () => {
      face = document.createElement("canvas");
      face.className = "face";
      globe.append(face);
      try {
        const offscreen = face.transferControlToOffscreen();
        address = URL.createObjectURL(new Blob(["(" + String(faceWorker) + ")()"], { type: "text/javascript" }));
        worker = new Worker(address);
        worker.onerror = fail;
        // it says so once it has drawn a frame, and the page's own drawing rests
        worker.onmessage = () => {
          drawn = true;
          hear?.({ turn: { running: false, at: now() } });
        };
        const first: GlobeMessage = { canvas: offscreen, land, look: look(face), turn: turn() };
        worker.postMessage(first, [offscreen]);
      } catch {
        fail();
      }
    };
    const unhand = () => {
      worker?.terminate();
      worker = null;
      if (address) URL.revokeObjectURL(address);
      address = "";
      face?.remove();
      face = null;
      drawn = false;
    };
    // a thread that could not be drawn on is dropped for good, and the page goes on
    // drawing the ball from where the turn is
    const fail = () => {
      refused = true;
      unhand();
      if (page && hear) hear({ look: look(page), turn: turn() });
    };
    const stop = () => {
      unhand();
      unpaint();
    };
    // the face is drawn while the globe is on screen: from here, again each time
    // the curtain comes back (the board puts it up once more as the onboarding
    // ends), at its new size when the window changes, and it ends with the curtain
    const check = () => {
      if (blind) return;
      if (!curtain.isConnected || !globe.getBoundingClientRect().width) return stop();
      if (!page) paint();
      if (!page) return;
      if (!worker && !refused && typeof OffscreenCanvas === "function" && typeof Worker === "function") hand();
      else tell({ look: look(face || page) });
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
      const was = turned();
      spun = was;
      since = now();
      going = !curtain.classList.contains("down");
      if (page || face) tell({ look: look(face || page!), turn: { running: going, at: since } });
    }).observe(curtain, { attributes: true, attributeFilter: ["class"] });
    check();

    // the face's drawing: the thread's own, handed the canvas, the coastline, how the
    // face looks and where the turn is, and drawing every frame itself from then on;
    // and, called with here, the page's, which gets back the function that takes the
    // same messages and draws on the page's own thread
    function faceWorker(here?: boolean){
      const RAD = Math.PI / 180;
      // the axis: TILT from upright, leaning LEAN of the way from sideways (to the
      // right in the picture) toward the viewer
      const TILT = 17.12 * RAD, LEAN = 59 * RAD;
      // the rim's grey where it is darkest, out of 1, and the light it is turned
      // away from: up, to the left and in front
      const SHADE = 0.32;
      const LIGHT = (() => { const n = Math.hypot(-0.45, 0.5, 0.74); return [-0.45 / n, 0.5 / n, 0.74 / n]; })();
      // the coastline is drawn in BANDS bands by depth, each thinner the nearer the
      // rim; the band nearest it is RIM of the line, and the circle is that wide too
      const BANDS = 5;
      const thinned = (band: number) => 0.3 + 0.7 * (band + 1) / BANDS;
      const RIM = thinned(0);
      let canvas: GlobeSurface | null = null, pen: GlobePen | null = null;
      let shade: GlobeSurface | null = null;
      let told = false;
      let side = 0, stroke = 0, colour = "#000000";
      // the coastline as rings of points on a ball of radius 1: x to the right, y up
      // to the North Pole and z toward the viewer, where longitude 0 faces out
      let rings: Float32Array[] = [];
      // the tilt, which never changes: a turn by TILT about the level line across
      // the picture that LEAN sets, which takes straight up to the axis
      const tilt = (() => {
        const kx = Math.sin(LEAN), kz = -Math.cos(LEAN), c = Math.cos(TILT), s = Math.sin(TILT), C = 1 - c;
        return [c + kx * kx * C, -kz * s, kx * kz * C,
                kz * s, c, -kx * s,
                kz * kx * C, kx * s, c + kz * kz * C];
      })();
      // the turn: how far round it was at since, out of 1, and whether it goes on from there
      let progress = 0, since = 0, duration = 5200, running = false, asked = false;
      const turned = (time: number) => running ? (progress + (time - since) / duration) % 1 : progress;
      // the land's path is one world of the flat map, 800 by 400 (x 0 at 180 degrees
      // west, y 0 at the North Pole), in moves and lines; each of its shapes becomes
      // a ring of points on the ball, a closed one ending where it began
      function onBall(path: string): Float32Array[] {
        const tokens = path.match(/[MmLlZz]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
        const flat: number[][] = [];
        let ring: number[] | null = null, x = 0, y = 0, x0 = 0, y0 = 0, relative = true;
        for (let k = 0; k < tokens.length;){
          const t = tokens[k];
          if (t === "M" || t === "m"){
            relative = t === "m";
            x = (relative ? x : 0) + Number(tokens[k + 1]);
            y = (relative ? y : 0) + Number(tokens[k + 2]);
            k += 3;
            x0 = x; y0 = y;
            ring = [x, y];
            flat.push(ring);
          } else if (t === "Z" || t === "z"){
            k++;
            if (ring && ring.length > 2) ring.push(x0, y0);
            x = x0; y = y0;
          } else if (t === "L" || t === "l"){
            k++;
            relative = t === "l";
          } else {
            x = (relative ? x : 0) + Number(t);
            y = (relative ? y : 0) + Number(tokens[k + 1]);
            k += 2;
            ring?.push(x, y);
          }
        }
        return flat.filter(points => points.length > 2).map(points => {
          const out = new Float32Array(points.length / 2 * 3);
          for (let k = 0; k < points.length / 2; k++){
            const lon = points[k * 2] / 800 * 2 * Math.PI - Math.PI, lat = Math.PI / 2 - points[k * 2 + 1] / 400 * Math.PI;
            out[k * 3] = Math.cos(lat) * Math.sin(lon);
            out[k * 3 + 1] = Math.sin(lat);
            out[k * 3 + 2] = Math.cos(lat) * Math.cos(lon);
          }
          return out;
        });
      }
      // the ball as it stands at this point of the turn, the tilt after the spin. it
      // turns eastward, so the face toward the viewer moves left to right as the
      // strip does, and at the strip's start it faces 90 degrees west, as the
      // strip's middle does, so the longitude facing out on both is the same all the
      // way round, to within the degree or so the tilt moves it
      function standing(turn: number): number[] {
        const a = (90 + 360 * turn) * RAD, cs = Math.cos(a), ss = Math.sin(a), t = tilt;
        return [t[0] * cs - t[2] * ss, t[1], t[0] * ss + t[2] * cs,
                t[3] * cs - t[5] * ss, t[4], t[3] * ss + t[5] * cs,
                t[6] * cs - t[8] * ss, t[7], t[6] * ss + t[8] * cs];
      }
      // the coastline as the ball shows it: every ring turned by m onto a circle of
      // radius r about (c, c), the far half (z at or below 0) left out, a line crossing
      // the rim cut where it meets it, and each piece put in the band of its depth
      function shores(m: number[], c: number, r: number): Path2D[] {
        const paths = Array.from({ length: BANDS }, () => new Path2D());
        const ends = new Float64Array(BANDS * 2).fill(NaN);
        const piece = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
          const x0 = c + r * ax, y0 = c - r * ay, x1 = c + r * bx, y1 = c - r * by;
          const band = Math.min(BANDS - 1, Math.max(0, Math.floor((az + bz) / 2 * BANDS)));
          const path = paths[band];
          if (ends[band * 2] !== x0 || ends[band * 2 + 1] !== y0) path.moveTo(x0, y0);
          path.lineTo(x1, y1);
          ends[band * 2] = x1;
          ends[band * 2 + 1] = y1;
        };
        for (const ring of rings){
          let px = 0, py = 0, pz = -1;
          for (let k = 0; k < ring.length; k += 3){
            const x = ring[k], y = ring[k + 1], z = ring[k + 2];
            const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z;
            if (k > 0 && (Z > 0 || pz > 0)){
              if (Z > 0 && pz > 0) piece(px, py, pz, X, Y, Z);
              else {
                // where the line meets z = 0, put out onto the rim
                const f = pz / (pz - Z);
                let hx = px + (X - px) * f, hy = py + (Y - py) * f;
                const n = Math.hypot(hx, hy) || 1;
                hx /= n;
                hy /= n;
                if (Z > 0) piece(hx, hy, 0, X, Y, Z);
                else piece(px, py, pz, hx, hy, 0);
              }
            }
            px = X; py = Y; pz = Z;
          }
        }
        return paths;
      }
      // the rim's grey: each spot of the ball as grey as it is turned away from the
      // light, the lit middle left white so the coastline reads on white. drawn once
      // for each size of the face and laid under the coastline every frame
      function shaded(r: number): GlobeSurface | null {
        if (!(r > 0)) return null;
        const wide = Math.ceil(r * 2) + 2, o = wide / 2;
        const sheet: GlobeSurface = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(wide, wide)
          : Object.assign(document.createElement("canvas"), { width: wide, height: wide });
        const ink = sheet.getContext("2d") as GlobePen | null;
        if (!ink) return null;
        const picture = ink.createImageData(wide, wide), data = picture.data;
        for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++){
          const nx = (i + 0.5 - o) / r, ny = -(j + 0.5 - o) / r, rr = nx * nx + ny * ny;
          if (rr > 1.02) continue;
          const nz = Math.sqrt(Math.max(0, 1 - rr));
          const lit = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
          data[(j * wide + i) * 4 + 3] = Math.round(255 * SHADE * Math.pow(Math.min(1, Math.max(0, (0.8 - lit) / 0.8)), 1.6));
        }
        ink.putImageData(picture, 0, 0);
        return sheet;
      }
      function lay(look: GlobeLook){
        if (!canvas || look.side < 1) return;
        if (look.side !== side || look.stroke !== stroke){
          side = look.side;
          stroke = look.stroke;
          canvas.width = canvas.height = side;
          shade = shaded(side / 2 - stroke * RIM);
        }
        colour = look.colour;
      }
      // one frame: the grey and the coastline inside the circle, then the circle.
      // the grey stays grey when the coastline and the circle are red
      function draw(){
        if (!pen || side < 1) return;
        const c = side / 2, ring = stroke * RIM, r = c - ring;
        pen.clearRect(0, 0, side, side);
        pen.save();
        pen.beginPath();
        pen.arc(c, c, r, 0, Math.PI * 2);
        pen.clip();
        // inside the circle the face is opaque white, so a face drawn over another hides it
        pen.fillStyle = "#ffffff";
        pen.fillRect(0, 0, side, side);
        if (shade) pen.drawImage(shade, c - shade.width / 2, c - shade.height / 2);
        pen.strokeStyle = colour;
        pen.lineCap = "round";
        pen.lineJoin = "round";
        const paths = shores(standing(turned(performance.timeOrigin + performance.now())), c, r);
        for (let band = 0; band < BANDS; band++){
          pen.lineWidth = stroke * thinned(band);
          pen.stroke(paths[band]);
        }
        pen.restore();
        pen.beginPath();
        pen.arc(c, c, c - ring / 2, 0, Math.PI * 2);
        pen.lineWidth = ring;
        pen.strokeStyle = colour;
        pen.stroke();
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
      function hear(said: GlobeMessage){
        if (said.canvas && said.land){
          canvas = said.canvas;
          pen = canvas.getContext("2d") as GlobePen | null;
          // a canvas that cannot be drawn on: the page's drawing says so to the page, and
          // the thread's as an error, which the page hears as the thread failing
          if (!pen) throw new Error("the globe has no canvas to draw on");
          rings = onBall(said.land);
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
        // the thread says once that it has drawn a frame, so the page can leave it to it
        if (!here && !told && pen && side > 0){
          told = true;
          postMessage("drawn");
        }
        if (running) ask();
      }
      if (here) return hear;
      onmessage = (event: MessageEvent<GlobeMessage>) => hear(event.data);
    }
  })();
