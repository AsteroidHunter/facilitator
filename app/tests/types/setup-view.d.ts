// types for setup-view-unit.test.cts, global, types only

// a fake element the cover over the downloads the agents wait on is built of: enough of
// one to drive it, with the listeners it was given, one by event
interface SetupViewFakeElement {
  tag: string;
  tagName: string;
  inert: boolean;
  readonly children: SetupViewFakeElement[];
  hasAttribute(name: string): boolean;
  id: string;
  type: string;
  tabIndex: number;
  kids: SetupViewFakeElement[];
  parent: SetupViewFakeElement | null;
  on: Record<string, (event: SetupViewFakeEvent) => void>;
  dataset: Record<string, string>;
  style: Record<string, string>;
  attrs: Record<string, string>;
  hidden: boolean;
  isConnected: boolean;
  textContent: string;
  className: string;
  classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean };
  closest(selector: string): SetupViewFakeElement | null;
  setAttribute(name: string, value: unknown): void;
  removeAttribute(name: string): void;
  append(...nodes: SetupViewFakeElement[]): void;
  appendChild(node: SetupViewFakeElement): SetupViewFakeElement;
  addEventListener(type: string, fn: (event: SetupViewFakeEvent) => void): void;
  focus(): void;
  contains(node: unknown): boolean;
  click(): void;
}
// the document: the element holding the focus, its listeners by event, and the elements it makes
interface SetupViewFakeDocument {
  activeElement: SetupViewFakeElement | null;
  listeners: Record<string, (event: SetupViewFakeEvent) => void>;
  addEventListener(type: string, fn: (event: SetupViewFakeEvent) => void): void;
  createElement(tag: string): SetupViewFakeElement;
}
// a key, a press or a focus handed to a listener, and what the listener did with it
interface SetupViewFakeEvent {
  key?: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  // a storage event's: the value the key now holds
  newValue?: string | null;
  target?: unknown;
  stopped: boolean;
  prevented: boolean;
  stopPropagation(): void;
  preventDefault(): void;
}
// a timer of the hand-turned clock, run once the clock passes at
interface SetupViewTimer {
  fn: () => void;
  at: number;
  done?: boolean;
}
// what the harness hands a test: the context, the document and the window's own
// listeners, the view and its parts, the asks to try again and how each is answered,
// the spinners started, and the test's hands on the clock
interface SetupViewHarness {
  context: import("node:vm").Context;
  document: SetupViewFakeDocument;
  host: SetupViewFakeElement;
  windowListeners: Record<string, (event: SetupViewFakeEvent) => void>;
  view: any;
  veil: SetupViewFakeElement;
  box: SetupViewFakeElement;
  work: SetupViewFakeElement;
  words: SetupViewFakeElement;
  bar: SetupViewFakeElement;
  fill: SetupViewFakeElement;
  title: SetupViewFakeElement;
  why: SetupViewFakeElement;
  close: SetupViewFakeElement;
  again: SetupViewFakeElement;
  asked(): number;
  refreshed(): number;
  answerAgain(status: number): Promise<void>;
  spinners(): number;
  pass(ms: number): Promise<void>;
  settle(): Promise<void>;
}
