// visibility: what the page is told about being seen (card-logic.js:1070-1077 reads it)
(() => {
  try {
    return { visibilityState: document.visibilityState, hidden: document.hidden };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
})()
