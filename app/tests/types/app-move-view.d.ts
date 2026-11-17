// types for app-move-view-unit.test.cts, global, types only; the fakes are setup-view.d.ts's

// one answer of the board to GET /app-move, as the cover's own ask hands it: the status and the JSON
interface AppMoveAnswerFake {
  status: number;
  body: Record<string, unknown> | null;
}
// what the harness hands a test: the context, the document and the window's own listeners, the
// view and its parts (the work with its block, line and bar, and the box with its buttons), the
// browser's storage, the board's queued answers and the asks made, and the test's hands on the clock
interface AppMoveHarness {
  context: import("node:vm").Context;
  document: SetupViewFakeDocument;
  host: SetupViewFakeElement;
  windowListeners: Record<string, (event: SetupViewFakeEvent) => void>;
  view: any;
  veil: SetupViewFakeElement;
  work: SetupViewFakeElement;
  box: SetupViewFakeElement;
  block: SetupViewFakeElement;
  title: SetupViewFakeElement;
  lead: SetupViewFakeElement;
  list: SetupViewFakeElement;
  words: SetupViewFakeElement;
  bar: SetupViewFakeElement;
  fill: SetupViewFakeElement;
  boxTitle: SetupViewFakeElement;
  why: SetupViewFakeElement;
  row: SetupViewFakeElement;
  close: SetupViewFakeElement;
  tryAgain: SetupViewFakeElement;
  stored: Record<string, string>;
  answer(...next: (AppMoveAnswerFake | null)[]): void;
  asked(): number;
  againAsked(): number;
  refreshed(): number;
  answerAgain(status: number): Promise<void>;
  settle(): Promise<void>;
  pass(ms: number): Promise<void>;
  clock(): number;
}
