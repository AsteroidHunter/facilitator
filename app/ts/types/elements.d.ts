// what the pages hang on elements. an element with a role gets an interface of its
// own (host.d.ts); what is set on elements of any kind is added to HTMLElement here,
// each with what sets it. pages only, global, types only

// in an html page every element is an html, svg or mathml element, and each of those
// has a style, a dataset and focus: the dom declares them on those three, not on Element
interface Element extends ElementCSSInlineStyle, HTMLOrSVGElement {}

// an event's target that the code checks is an element before it reads one of its
// members (e.target.closest && e.target.closest(...)): a node of the page, mostly an
// element, a text node at times
type MaybeElement = Node & Partial<HTMLElement>;

// the focused element, or an event's target, as the pages read it after asking its
// tagName: an element of the page, with an input's type when it is one
type FocusedElement = HTMLElement & { type?: string };

interface HTMLElement {
  // riseBand's fade at the head of a scroller: its depth, the air under it and how
  // far it is drawn (card-logic.js, index.html, onboarding.html)
  _fade?: number;
  _air?: number;
  _up?: number;
}
