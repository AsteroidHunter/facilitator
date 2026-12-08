// types for the phone input trail's tests (phone-input-trail.test.cts and
// phone-input-trail-browser.test.cts), global, types only

// one entry of a trail batch as the phone sends it, at ms after the batch's start
interface TrailTestEvent {
  at: number;
  e: string;
  k?: string;
  m?: string;
  to?: string;
  from?: string;
  s?: string;
  why?: string;
  n?: number;
  ms?: number;
  h?: [number, number][];
  // a media entry (inputTrail's media): which record it is (w) and the file's bytes (b)
  w?: string;
  b?: number;
}
// a trail batch's one report, and the body a send carries
interface TrailTestReport {
  kind: string;
  v: number;
  n: number;
  start: number;
  lost: number;
  reason: string;
  events: TrailTestEvent[];
}
interface TrailTestBatch {
  reports: TrailTestReport[];
}
// a trail report as the board's dated client log holds it: the report's own fields, and what the
// server adds (the page, the client, the window and the batch's start as a time)
interface TrailTestRecord extends TrailTestReport {
  page: string;
  client: string;
  window: string;
  started: string;
}
// a field the trail's reply hook asks about, in the fixture's small page
interface TrailTestElement {
  tagName: string;
  reply?: boolean;
  isConnected?: boolean;
  getClientRects?: () => unknown[];
}
// the magic box script loaded in a bare sandbox, and a box page as its frame runs it
interface TrailTestSandbox {
  globalThis?: unknown;
  MagicBox?: { pageDoc(html: string, word: string, sized?: boolean, tall?: boolean): string };
}
interface TrailTestFramePage {
  window?: unknown;
  parent?: { postMessage(message: string): unknown };
  [name: string]: unknown;
}
