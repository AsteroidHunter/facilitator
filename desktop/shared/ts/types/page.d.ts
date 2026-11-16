// the board page's own globals that the probes read (probes/*.js): each probe runs
// in the board's page as one expression. typed from the page's own declarations
// (app/index.html, app/card-logic.js, app/compose-format.js), the parts the probes
// use. global, types only

// a card of the board's /state, as the probes read it (app/server.py, _ui_state)
interface ProbeBox {
  id: string;
  project: string;
  replies: number;
}
// the board's last /state (lastState)
interface ProbeState {
  boxes: ProbeBox[];
}
// a card's parts on the page (els[id]): its reply's scrolling view and its composer
interface ProbeCardParts {
  replyview?: HTMLElement;
  ta: HTMLTextAreaElement;
}
// a codemirror editor view, the parts the probes use (the composer's formatted face,
// the file navigator's editor)
interface ProbeEditorView {
  state: { doc: { toString(): string }; selection: { main: { head: number } } };
  contentDOM: HTMLElement;
  focus(): void;
  domAtPos(pos: number): { node: Node; offset: number };
}
// the file navigator's host element, with its list
type ProbeNavHost = HTMLElement & { _filenav?: { list: HTMLElement } };

declare var lastState: ProbeState | null;
declare var els: Record<string, ProbeCardParts>;
declare var activeProject: string;
declare var selectedId: string | null;
declare var stageScale: number;
declare var stageTx: number;
declare var stageTy: number;
declare var STAGE_BAR: number;
declare var FOCUS: boolean;
declare var FIT_REGIONS: string[];
declare var LEFT_MID_REGIONS: string[];
declare var FILENAV_MOUNTS: Record<string, unknown>;
declare var fileNavView: ProbeEditorView | null;
declare var fileNavOpen: object | null;
declare function frameLimits(): { left: number; right: number; bottom: number };
declare function contentBounds(ids?: string[]): { right: number; bottom: number; any: boolean };
declare function rowsOf(state: ProbeState): string[];
declare function setTab(lane: string): void;
declare function setHome(on: boolean): void;
declare function select(id: string, opts?: object): void;
declare function fileNavHost(): ProbeNavHost | null;
declare function fileNavClose(): void;

// what the frame probe keeps on the page between calls
interface ProbeFrames {
  installedAt: number;
  frames: number;
  over50: number;
  over100: number;
  over250: number;
  longest: number;
  visibleMs: number;
  last: number | null;
}
// one key the keys probe recorded
interface ProbeKey {
  key: string;
  code: string;
  alt: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  repeat: boolean;
  trusted: boolean;
  t: number;
  target: string | null;
  defaultPrevented: boolean | null;
}

// what the fit probe reads (fit-probe.js)
interface FitReading {
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  stageScale: number | null;
  stageTx: number | null;
  stageTy: number | null;
  respMode: string | null;
  stageBar: number | null;
  focus: boolean | null;
  displayModeFullscreen: boolean;
  frameLimits: { left: number; right: number; bottom: number } | null;
  all: { right: number; bottom: number; any: boolean } | null;
  leftMid: { right: number; bottom: number; any: boolean } | null;
  expectedWideScale: number | null;
}
// what the keys probe keeps on the page between calls
interface ProbeKeys {
  installedAt: number;
  events: ProbeKey[];
}
// where the caret probe puts the caret: an editor view, or a plain field
interface CaretTarget {
  view: ProbeEditorView | null;
  field: HTMLTextAreaElement | null;
}
// what the caret probe found in one editor, or why it could not look
type CaretResult = { samples?: CaretSample[]; [field: string]: unknown } | null;

// one caret position the caret probe measured (caret-probe.js)
interface CaretSample {
  pos: number;
  kind: string;
  block: boolean;
  engine: boolean;
  cmHead: number | null;
  gapX?: number | null;
  sameRow?: boolean;
}
// one step of the scripted session (session.js)
interface SessionStep {
  step: string;
  startMs: number;
  ms: number;
  ok: boolean;
  detail?: unknown;
  error?: string;
}

interface Window {
  // the one page global the probes that install something keep it in
  __facilitatorProbes?: { frames?: ProbeFrames; keys?: ProbeKeys };
  // the board's typing box module (app/compose-format.js), the part the caret probe uses
  ComposeFormat?: { fieldOf(ta: HTMLTextAreaElement): { view?: ProbeEditorView | null } | null };
}
