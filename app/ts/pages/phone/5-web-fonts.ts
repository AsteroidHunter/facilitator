
  // the web font sheets, asked for without holding any paint. linked in the
  // head they kept the whole page blank until they arrived, and they come from
  // another site that nothing here can hurry. each goes in under a media query
  // no screen matches, which the browser fetches without waiting on, and is
  // switched on the moment it lands. the curtain waits for them and for the
  // faces they name (webFacesLanded, below), so the board it uncovers is
  // already in its own faces; a sheet that fails is an answer too, and the page
  // keeps the fallback faces its stacks name
  window.webFontSheets = Promise.all([
    "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap",
    "https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap",
  ].map(href => new Promise<void>(settle => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.media = "print";
    link.addEventListener("load", () => { link.media = "all"; settle(); }, { once: true });
    link.addEventListener("error", () => settle(), { once: true });
    link.href = href;
    document.head.appendChild(link);
  })));
