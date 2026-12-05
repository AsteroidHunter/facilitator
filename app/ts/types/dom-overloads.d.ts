// the few overloads that let a call site in the pages take its type without
// parentheses, so its line erases back to what it was. pages only, global, types only.
//
// interface merging puts these ahead of the dom's own signatures, so each set first
// repeats the dom's own form: a call with no type argument resolves exactly as it
// would without this file.

// performance.getEntriesByType("navigation"): the navigation's own entry, which the dom
// types as any entry, read for how this load came about (pageNoteFind)
interface Performance {
  getEntriesByType(type: "navigation"): PerformanceNavigationTiming[];
}

// document.getElementById<HTMLInputElement>("x") for an element the page's own markup
// makes an input, a textarea or the like
interface Document {
  getElementById<E extends HTMLElement = HTMLElement>(elementId: string): E | null;
}

// an event whose target the listener reads as an element: the target of an event
// dispatched in a page's markup is the element it happened in
type Targeted<E extends Event, T extends EventTarget = Element> = E & { readonly target: T };

// an event that crosses from one node to another (pointerover, pointerout, focusin):
// the node it came from or goes to, read as the page's nodes are
type Crossing<E extends Event> = E & { readonly relatedTarget: MaybeElement | null };

// one listener for a key and for the input it makes (beforeinput and keydown): read for
// the key's name, which an input event has none of
type KeyOrInput = (InputEvent | KeyboardEvent) & { key?: string };
// one listener for a press by touch or by the mouse (touchstart and mousedown): read for
// its touches where it is a touch, and for its place and button only where it is not
type PressEvent = MouseEvent & Partial<Pick<TouchEvent, "touches">>;

// a listener whose event is more than the event map says (Targeted, above), named as
// a type argument, el.addEventListener<"click", Targeted<PointerEvent>>("click", e => ...),
// or by the listener's own annotation. the type must be one of the event's own. the
// dom declares its listeners again on each kind of element (HTMLDivElement, ...),
// which hides these, so a kind the pages put such a listener on is named below too
interface HTMLElement {
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (this: HTMLElement, ev: HTMLElementEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof HTMLElementEventMap, E extends HTMLElementEventMap[K]>(type: K, listener: (this: HTMLElement, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
interface Document {
  addEventListener<K extends keyof DocumentEventMap>(type: K, listener: (this: Document, ev: DocumentEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof DocumentEventMap, E extends DocumentEventMap[K]>(type: K, listener: (this: Document, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
// the kinds of element the pages make with card-logic.js's h and put such a listener on
interface HTMLDivElement {
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (this: HTMLDivElement, ev: HTMLElementEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof HTMLElementEventMap, E extends HTMLElementEventMap[K]>(type: K, listener: (this: HTMLDivElement, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
interface HTMLButtonElement {
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (this: HTMLButtonElement, ev: HTMLElementEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof HTMLElementEventMap, E extends HTMLElementEventMap[K]>(type: K, listener: (this: HTMLButtonElement, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
interface HTMLSpanElement {
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (this: HTMLSpanElement, ev: HTMLElementEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof HTMLElementEventMap, E extends HTMLElementEventMap[K]>(type: K, listener: (this: HTMLSpanElement, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
// a card's typing row (card-logic.js's wireAttachmentTransfer: a drop or a paste of files)
interface HTMLTextAreaElement {
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, listener: (this: HTMLTextAreaElement, ev: HTMLElementEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof HTMLElementEventMap, E extends HTMLElementEventMap[K]>(type: K, listener: (this: HTMLTextAreaElement, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
// the same for a listener the page puts on its window by a bare addEventListener
declare function addEventListener<K extends keyof WindowEventMap, E extends WindowEventMap[K]>(type: K, listener: (this: Window, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
interface Window {
  addEventListener<K extends keyof WindowEventMap>(type: K, listener: (this: Window, ev: WindowEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions): void;
  addEventListener<K extends keyof WindowEventMap, E extends WindowEventMap[K]>(type: K, listener: (this: Window, ev: E) => unknown, options?: boolean | AddEventListenerOptions): void;
}
// the same listener taken off again (folder-picker.js's close takes off the keydown
// listener its bind put on the window, home-widgets.js's overlay the focusin listener it
// put on the document)
interface Window {
  removeEventListener<K extends keyof WindowEventMap>(type: K, listener: (this: Window, ev: WindowEventMap[K]) => unknown, options?: boolean | EventListenerOptions): void;
  removeEventListener<K extends keyof WindowEventMap, E extends WindowEventMap[K]>(type: K, listener: (this: Window, ev: E) => unknown, options?: boolean | EventListenerOptions): void;
}
interface Document {
  removeEventListener<K extends keyof DocumentEventMap>(type: K, listener: (this: Document, ev: DocumentEventMap[K]) => unknown, options?: boolean | EventListenerOptions): void;
  removeEventListener<K extends keyof DocumentEventMap, E extends DocumentEventMap[K]>(type: K, listener: (this: Document, ev: E) => unknown, options?: boolean | EventListenerOptions): void;
}

// an array's test of its members (some) that reads them as a narrower kind than the
// array's own, named as a type argument, changes.some<DrawerChange>(change => ...), for
// a list whose members the page's own code makes all of that kind
interface Array<T> {
  some(predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: unknown): boolean;
  some<U extends T>(predicate: (value: U, index: number, array: T[]) => unknown, thisArg?: unknown): boolean;
}
