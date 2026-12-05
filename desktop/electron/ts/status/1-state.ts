
  // which page this is, from the query the app loads it with (state=starting, or error), set before the page's first paint
  // so that the startup globe below is on screen for a board that is starting and never for a refusal, whose words and
  // button are the page's own (status.js)
  document.documentElement.dataset.state = new URLSearchParams(location.search).get("state") || "starting";
