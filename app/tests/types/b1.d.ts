// types for the board's tests of batch b1, global, types only

// a board one of the box-*-browser tests starts with box-typing-fixture.cts's start: its
// server, the browser it opens tabs in and the calls that make cards and tabs
type BoxTypingBoard = Awaited<ReturnType<import("../box-typing-fixture.cts").Api["start"]>>;

// a key the board's window saw, as box-ime-enter-browser.test.cts's watch hands it back
// to node through its exposed __keySeen
interface BoxImeEnterKey {
  key: string;
  keyCode: number;
  composing: boolean;
}
// the tab box-ime-enter-browser.test.cts plays its input method in: a page whose
// exposed __keySeen is handed each key the window sees
type BoxImeEnterPage = { exposeFunction(name: "__keySeen", seen: (key: BoxImeEnterKey) => unknown): Promise<void> } & import("puppeteer-core").Page;

// node's http server, named so an interface can extend it (FreePortProbe)
type FreePortHttpServer = import("node:http").Server;
// an http server a browser test binds to a loopback port and then reads the port of
// (attachments-browser, chat-failed-mark, bridge-auth, composer-caret-and-height and
// the other tests that find a free port or serve the pages themselves): bound to a
// port, its address is the port's, never a pipe's name
interface FreePortProbe extends FreePortHttpServer {
  address(): import("node:net").AddressInfo;
}
// a copy of server.py a browser test starts with its stdout and stderr piped to it
// (spawn with stdio ["ignore", "pipe", "pipe"]: attachments-browser, chat-failed-mark,
// control-enter-and-random-browser and the other tests that run the server themselves)
type PipedServerChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// a tab attachments-browser.test.cts opens (openPage): puppeteer's page, with the
// uncaught errors its pageerror listener collects for closePage to check
type AttachmentsPage = PageErrorWatchedPage & { fixtureErrors: string[] };

// what composer-caret-and-height.test.cts's formatted measure reads at one stage scale:
// the glyph's row from the editor, the block's and its lift's boxes, the font size and the height of its capitals
interface ComposerCaretScaleRead {
  caretOn: boolean;
  glyphH: number;
  glyphMid: number;
  blockH: number;
  blockTop: number;
  blockMid: number;
  dx: number;
  liftH: number;
  liftTop: number;
  fontPx: number;
  capPx: number;
}
// what composer-caret-and-height.test.cts's plain measure reads at one stage scale: the
// block's box against the field's, and the font size and the height of its capitals
interface ComposerCaretPlainScaleRead {
  caretOn: boolean;
  blockH: number;
  blockTop: number;
  blockBottom: number;
  fieldTop: number;
  fieldBottom: number;
  fontPx: number;
  capPx: number;
}

// a tab a browser test watches for its page's uncaught errors and reads each one's
// message (page.on("pageerror", error => ... error.message)): puppeteer types what a
// page throws unknown, and the test reads it as the error the board's page threw, any
// as a value the page hands back (control-enter-and-random-browser,
// default-layout-browser, desktop-history-arrival, attachments-browser,
// background-default-browser, chat-failed-mark)
type PageErrorWatchedPage = { on(type: "pageerror", handler: (error: any) => unknown): unknown } & import("puppeteer-core").Page;

// one answer of bridge-auth.test.cts's raw request: its status, its headers and its
// body as text
interface BridgeAuthResponse {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// a server bridge-auth.test.cts starts (start): the spawned server.py, with what it has
// printed so far
type BridgeAuthChild = PipedServerChild & { output(): string };

// a block cursor reading dynamic-block-cursor.test.cts's assertAdvance checks: the
// rendered advance of the grapheme after the caret (null where none was measured) and
// the drawn block's box
interface DynamicBlockCursorAdvance {
  expected: number | null;
  caret: { left: number; right: number; width: number };
}
// what dynamic-block-cursor.test.cts's CodeMirror read hands back for one position: the
// grapheme after it, its advance from the editor's coordinates, and the drawn block
interface DynamicBlockCursorGlyphRead {
  segment: string;
  expected: number;
  caret: { left: number; right: number; width: number };
}
// what dynamic-block-cursor.test.cts's plain composer read hands back: the field's
// fractional width and the mirror's, where the end cursor should stand, the drawn
// block and the field's box, and the textarea's scroll and client heights
interface DynamicBlockCursorWrapRead {
  availableWidth: number;
  mirrorWidth: number;
  expectedLeft: number;
  caret: { left: number; top: number; bottom: number };
  field: { top: number; bottom: number };
  scrollHeight: number;
  clientHeight: number;
}
// what dynamic-block-cursor.test.cts's formatted composer read hands back: whether the
// editor is on, the caret's place from the editor (null where it has none), the drawn
// block, the row's box, and the editor's lines and text
interface DynamicBlockCursorFormattedRead {
  formatted: boolean;
  expectedLeft: number | null;
  expectedTop: number | null;
  caret: { left: number; top: number; bottom: number; width: number };
  field: { top: number; bottom: number; left: number; right: number };
  lines: number;
  text: string;
}
// what dynamic-block-cursor.test.cts's list read hands back for one position: the
// grapheme after it, the editor's box for the position (null where it has none), its
// advance (null at a line's end), the drawn block, and the editor's text
interface DynamicBlockCursorListRead {
  position: number;
  segment: string;
  start: { left: number; top: number; width: number; height: number } | null;
  expected: number | null;
  caret: { left: number; right: number; top: number; width: number; height: number };
  text: string;
}

// a tab chat-failed-mark.test.cts opens (openThread): puppeteer's page, with the uncaught
// errors its pageerror listener collects for closePage to check
type ChatFailedMarkPage = PageErrorWatchedPage & { fixtureErrors: string[] };
// the stand-in network chat-failed-mark.test.cts's wire puts on the page's window
// (window.__net): what the next sends do, the receipt lookup's state, the sends made, how
// often the receipt was asked for, and the board's answers to the sends that reached it
interface ChatFailedMarkNet {
  send: string[];
  op: string | null;
  sends: string[];
  asked: number;
  replies: any[];
}

// a card as desktop-history-arrival.test.cts reads it from the board's /state
// (boardBox): its id, lane and place, and the final replies the board counts on it
interface DesktopHistoryArrivalBox {
  id: string;
  project: string;
  done: boolean;
  parked: boolean;
  replies: number;
  olderReplies: number;
}
// one reading of the shown card's history control, taken on each animation frame by
// desktop-history-arrival.test.cts's installSampler: the card and the control's style
interface DesktopHistoryArrivalSample {
  id: string;
  opacity: number;
  visibility: string;
  pointerEvents: string;
}

// one font file a tab of desktop-spacing.test.cts fetched, as open records it from the
// tab's responses: its address and its status
interface DesktopSpacingFontResponse {
  url: string;
  status: number;
}
// a tab desktop-spacing.test.cts opens on the board: puppeteer's page, with the font
// files it fetched listed on it once open has set the list
type DesktopSpacingPage = import("puppeteer-core").Page & { _spacingFontResponses?: DesktopSpacingFontResponse[] };
// what desktop-spacing.test.cts's geometry reads of the selected card's response: the
// gaps above and below it, its line grid, the fonts in play, the white the eye sees
// around its ink, and (set after the read) the font files the tab fetched
interface DesktopSpacingGeometry {
  label: string;
  viewport: number[];
  topGap: number;
  bottomGap: number;
  difference: number;
  lineHeight: number;
  marginTop: number;
  marginBottom: number;
  answerBottom: number;
  pendingTop: number;
  fontProof: { status: string; plexSans: boolean; plexMono: boolean; inter: boolean; replyFamily: string };
  visibleInkGaps: {
    top: number;
    bottom: number;
    upperShare: number;
    lowerShare: number;
    visibleAnswerBottom: number;
    markRoom: number;
    firstLine: { top: number; bottom: number };
    lastLine: { top: number; bottom: number } | undefined;
    metrics: { actualAscent: number; actualDescent: number; fontAscent: number; fontDescent: number };
  };
  fontResponses?: DesktopSpacingFontResponse[];
}
