
  // the web font sheets, the board's own files under /fonts, asked for without
  // holding any paint. linked in the head they kept the whole page blank until
  // they arrived, and the phone may be a slow road from the Mac. each goes in
  // under a media query no screen matches, which the browser fetches without
  // waiting on, and is switched on the moment it lands. the curtain waits for
  // them and for the faces they name (webFacesLanded, below), so the board it
  // uncovers is already in its own faces; a sheet that fails is an answer too,
  // and the page keeps the fallback faces its stacks name
  window.webFontSheets = Promise.all([
    "/fonts/board.css",
    "/fonts/inter.css",
  ].map(href => new Promise<void>(settle => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.media = "print";
    link.addEventListener("load", () => { link.media = "all"; settle(); }, { once: true });
    link.addEventListener("error", () => settle(), { once: true });
    link.href = href;
    document.head.appendChild(link);
  })));
