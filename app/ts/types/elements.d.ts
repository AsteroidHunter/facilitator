// what the pages hang on elements. an element with a role gets an interface of its
// own (host.d.ts); what is set on elements of any kind is added to HTMLElement here,
// each with what sets it. pages only, global, types only

interface HTMLElement {
  // riseBand's fade at the head of a scroller: its depth, the air under it and how
  // far it is drawn (card-logic.js, index.html, onboarding.html)
  _fade?: number;
  _air?: number;
  _up?: number;
}
