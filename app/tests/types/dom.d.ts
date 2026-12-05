// members of an element as the tests' page callbacks read them where puppeteer hands the
// element in typed only by its selector ($eval("#x", el => el.value) gives an Element):
// the element the test reaches there is the kind that has them. each member has the
// type the html element that has it gives it. global, types only
interface Element {
  // an input's text, as HTMLInputElement has it (bridge-auth.test.cts: $eval("#password", el => ...))
  value: string;
  // an element's inline style, as HTMLElement has it (desktop-spacing.test.cts: $eval(".box.sel .reply", node => node.style.marginTop))
  get style(): CSSStyleDeclaration;
  set style(cssText: string);
  // whether an element is hidden, as HTMLElement has it (phone-home.test.cts: $eval(".tk-tip", t => t.hidden))
  hidden: boolean | "until-found";
  // an element's data- attributes, as HTMLElement has them (phone-home.test.cts: $eval("#projlist .projrow:last-child", t => t.dataset.project))
  readonly dataset: DOMStringMap;
  // taking the focus off an element, as HTMLElement has it, for the page's focused element,
  // which no type argument reaches either (phone-drawer-keys-browser.test.cts: document.activeElement.blur())
  blur(): void;
}

// the element an animation's effect moves, as KeyframeEffect has it: the animations a page
// callback reads off document.getAnimations() are the page's CSS transitions and
// animations, whose effect is a KeyframeEffect, and no type argument reaches it
// (card-swipe-browser.test.cts: document.getAnimations().filter(a=>a.effect?.target?.matches?.(".box.cardswipe")))
interface AnimationEffect {
  readonly target?: Element | null;
}
