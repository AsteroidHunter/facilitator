// what card-report.js sends the board (/clientlog) and holds while it gathers it: a
// page's reports of what went wrong, and the phone's incident history. pages only,
// global, types only

// a report of a page error, a failed request or a late timer (add)
interface ClientReport {
  kind: string;
  message: string;
  file: string;
  line: number;
  col: number;
  box: string;
  count: number;
  route?: string;
  late?: number;
  doing?: string;
}

// what a report is made from (add): its message and its place, and for a failed request
// its route, for a late timer how late it ran and what the page was doing. a page's own
// report (reportProblem) adds any fields of its own, so each is read for what it is
// (cut, Number) and none is taken as it comes
interface ReportDetail {
  message?: unknown;
  file?: unknown;
  line?: unknown;
  col?: unknown;
  route?: unknown;
  late?: unknown;
  doing?: unknown;
  [field: string]: unknown;
}
// a handler, timer or frame callback the phone runs inside its catch (catchEntries), as the
// page passed it: called with what the browser hands it, its answer passed back
type ReportEntry = (this: unknown, ...args: unknown[]) => unknown;
// the page's latest thrown error, for the phone's last breath note (add, reportPulse):
// its message and file cut short, its line, and when
interface ReportError {
  msg: string;
  file: string;
  line: number;
  at: number;
}

// fetch's first argument as the reporter reads it: a URL object has no url of its own
type FetchInput = string | Request | (URL & { url?: undefined });

// one field of the phone's history: a fixed word, a flag or a bounded number
type HistoryValue = string | number | boolean | null | undefined;
// a history's fields as clean() keeps them, and as a page hands them in: each a fixed
// word, a flag or a bounded number. the ones the history reads by name have the kind
// clean() keeps them as (its numbers, flags and choices): how long a step took and the
// status of a request, the gesture's part, the lifecycle and why a line was lost, the
// card, and whether the phone was online (set by the history itself); a bucket of
// readings or of observer runs counts them and keeps the longest (pollSummary,
// observerSample)
interface HistoryFields {
  ms?: number;
  status?: number;
  count?: number;
  serverMs?: number;
  part?: string;
  lifecycle?: string;
  why?: string;
  box?: string;
  online?: boolean;
  [field: string]: HistoryValue;
}
// one event of the phone's history (append): what it is, when it happened, and its fields
interface HistoryEvent extends HistoryFields {
  event: string;
  time: number;
}
// a bucket of the board's readings (pollSummary): a poll event for each 10 seconds that
// counts the quick readings and keeps the longest, by the phone's clock and the server's
interface PollBucket extends HistoryEvent {
  count: number;
  ms: number;
  serverMs: number;
}
// a bucket of the observer's runs (observerSample): a phase event for each 20 seconds
// that counts them and keeps the longest
interface ObserverBucket extends HistoryEvent {
  part: string;
  count: number;
  ms: number;
}
// an event as an incident carries it: at, in ms from the mark, in place of time
interface IncidentEvent extends HistoryFields {
  event: string;
  at: number;
}
// the page's own fetch, as the phone's history calls it, on the window (realFetch.call)
interface HistoryFetch {
  call(win: Window, input: string, init?: RequestInit): Promise<Response>;
}
// a compact timing row (timingRow): the clock time, the kind of row and the surface, then
// its numbers, or a job's name; and its place in order, set unenumerable and never sent
interface TimingRow extends Array<number | string> {
  0: number;
  1: string;
  2: string;
  serial?: number;
}
// an incident's timing rows (captureSparse, fitTiming): how many were left out, whether
// the browser reports long tasks, and the rows
interface IncidentTiming {
  lost: number;
  longtasks: boolean;
  rows: TimingRow[];
}
// a keyboard scroll being timed (keyboardScroll): its surface, when it started and ended,
// and the clock of its last step, its last frame and the frame time it was offered
interface ScrollWindow {
  surface: string;
  start: number;
  end: number;
  step: number;
  frame: number;
  offered: number;
}
// a job timed inside a keyboard scroll (jobStart, jobEnd): its name and surface, and the
// switch and the generation it started in
interface TimingJob {
  name: string;
  surface: string;
  epoch: number;
  generation: number;
}
// an event begun and not yet ended (begin, end): what it is, when it began, its number,
// the generation and the switch it began in, whether the page was on show, and its fields
interface HistoryToken {
  event: string;
  time: number;
  seq: number;
  generation: number;
  modeEpoch: number;
  visible: boolean;
  detail: HistoryFields;
}
// an incident (capture, captureSparse, finishCollection); the fields that start with _
// are set unenumerable and never sent
interface IncidentReport {
  kind: string;
  v: number;
  reason: string;
  marked: number;
  box: string;
  lost: number;
  suppressed: number;
  build?: string;
  worker?: string;
  session?: string;
  events: IncidentEvent[];
  timing?: IncidentTiming;
  _enterOmitted?: boolean;
  _scrollOmitted?: boolean;
  _timingOmitted?: boolean;
  _timingSerial?: number;
  _markAt?: number;
  _streamOmitted?: boolean;
}
// what a save of the history came to (mark, upload)
interface MarkResult {
  status: string;
}
// a save still recording its seconds of recovery (collect)
interface HistoryCollection {
  initial: IncidentReport;
  markAt: number;
  resolve: (result: MarkResult) => void;
  timer: number | null;
  manual: boolean;
}
// the one save going out (upload)
interface UploadJob {
  task: number | null;
  timeout: number | null;
  controller: AbortController | null;
  resolve: ((result: MarkResult) => void) | null;
}

// the phone's incident history (card-report.js, phoneHistory), on the phone page only;
// every move is guarded and answers its fallback when it throws
interface PhoneHistory {
  setEnabled(on: boolean): void;
  keyboardScroll(...what: unknown[]): void;
  jobStart(...what: unknown[]): unknown;
  jobEnd(...what: unknown[]): void;
  begin(...what: unknown[]): unknown;
  end(...what: unknown[]): void;
  note(kind: string, detail?: object): void;
  identity(value: unknown): void;
  worker(value: unknown): void;
  version(): number;
  observerSample(...what: unknown[]): void;
  key(step: string, event?: KeyboardEvent, box?: string): void;
  capability(value: unknown): void;
  mark(...what: unknown[]): Promise<{ status: string }>;
  noScroll(...what: unknown[]): boolean;
  problem(kind: string, message: string): void;
  freeze(late: number): void;
  hide(): void;
}
// the same history read as its moves by name (the phone's tracePhone): each move a
// function of its own arguments, so a move called by a name the caller holds takes that
// move's arguments and answers what it answers
type PhoneHistoryMoves = { [M in keyof PhoneHistory]: (...what: Parameters<PhoneHistory[M]>) => ReturnType<PhoneHistory[M]> };
// the phone's input trail (card-report.js, inputTrail), on the phone page only, guarded the
// same way: m.html says which fields are the reply box and how tall the keyboard stands
interface InputTrailHooks {
  reply?: (el: HTMLElement) => boolean;
  keyboard?: () => number;
  // the reply box's own row: "send" for its arrow, "row" for the bare row around it, else ""
  part?: (el: HTMLElement) => string;
  // ms since the last send's press and since the last reading of the board was drawn, null for none
  since?: () => { send: number | null; reading: number | null };
  // the card a reply box belongs to: "shown", "browsed", "off" or "gone"
  card?: (el: Element) => string;
  // the page's own call that is letting go of a field just now (a name), else ""
  why?: () => string;
}
interface InputTrail {
  setEnabled(on: boolean): void;
  configure(hooks: InputTrailHooks): void;
  closed(): void;
  row(why: string): void;
  talk(step: string, way?: string, ms?: number, why?: string): void;
  frameKey(kind: string, mods?: string): void;
  send(via: string, from: Element | null | undefined, to: Element | null, refused?: boolean): void;
  back(state: string, from: Element | null, ms: number, kb?: boolean): void;
  media(entry: Record<string, unknown>): void;
  on(): boolean;
}
type InputTrailMoves = { [M in keyof InputTrail]: (...what: Parameters<InputTrail[M]>) => ReturnType<InputTrail[M]> | undefined };
// one entry the trail holds, as it is made (time is set when it is added), then held;
// the keyboard's readings after a close are watched by a TrailWatch
interface TrailInput {
  e: string; k?: string; to?: string; from?: string; m?: string; n?: number; ms?: number; s?: string; why?: string;
  h?: [number, number][]; time?: number; until?: number;
  // a reply box blur (card-report.js, inputTrail's blur) and a send or hand-back: the page's own readings
  by?: string; fn?: string; vis?: number; win?: number; sh?: number; cd?: string; sm?: number; rm?: number; tm?: number; via?: string; md?: number; kb?: number;
  // a media entry (card-report.js, inputTrail's media): what it is and its fixed fields; w is
  // also a talk entry's way (space, finger or clip)
  w?: string; id?: number; t?: string; b?: number; d?: number; how?: string; code?: number; drew?: boolean;
  rs?: number; p?: boolean; ok?: boolean; kept?: boolean; poster?: boolean; open?: boolean; sec?: string;
  os?: string; saf?: string; app?: boolean;
  // on: a reply box blur says 0 or 1 (the box is still on the page); a media entry says true or false
  on?: number | boolean;
}
type TrailEntry = TrailInput & { time: number };
// a return to the app (card-report.js, inputTrail's appreturn): an element as its tag, id
// and, for what held the focus, its classes; when the first of each event came between
// the hide and the show (Date.now); the return being watched; and the record it sends
interface ReturnPlace { tag: string; id: string; cls?: string }
interface ReturnFirsts { focus?: number; touch?: number; touchOn?: ReturnPlace; key?: number }
interface AppReturnRecord {
  kind: "appreturn"; v: 1; n: number; start: number; away: number; reason: string;
  hide: ReturnPlace | null; show: ReturnPlace | null; focus: number | null; hasFocus: boolean; hasFocus1s: boolean | null;
  touch: number | null; touchOn: ReturnPlace | null; key: number | null; ua?: string;
}
interface ReturnWatch { shown: number; record: AppReturnRecord; timers: number[] }
interface TrailWatch {
  entry: TrailInput & { h: [number, number][] };
  began: number;
  timer: number | null;
  read: (last?: boolean | Event) => void;
}

// a magic box's move being timed for its stall line (watchMove): what it is (open or
// close) and how it moves (words, or glides: timed only until its clock starts), when it started, its last frame's time
// (before its first, when the tap, timer or frame that began it began) and how far it
// had got then, each stall (two frames more than STALL apart, and how
// far the box had got), the long frames and tasks the browser named while it moved
// and the observers that took them, the page's own work meanwhile, and whether its
// line is done
interface BoxMoveWatch {
  what: string;
  how: string;
  start: number;
  last: number;
  share: number;
  gaps: { from: number; to: number; share: number }[];
  ahead: boolean; // a glide's clock was set ahead of the page's at the last frame
  waits: boolean; // a box of words whose clock waits for its first frames: no stall is kept till it starts
  began: boolean; // and its clock has started
  frames: PerformanceEntry[];
  tasks: PerformanceEntry[];
  work: { what: string; at: number; ms: number }[];
  seen: { seen: PerformanceObserver; into: PerformanceEntry[] }[];
  done: boolean;
}
// a long animation frame as Chromium hands it over (PerformanceLongAnimationFrameTiming):
// when its rendering and its style and layout began, and the scripts that ran in it over
// 5 ms, each with its function, its file, what called it and its forced layout
interface LongFrameScript {
  duration: number;
  startTime: number;
  invoker?: string;
  invokerType?: string;
  sourceURL?: string;
  sourceFunctionName?: string;
  forcedStyleAndLayoutDuration?: number;
}
interface LongFrameEntry extends PerformanceEntry {
  renderStart?: number;
  styleAndLayoutStart?: number;
  scripts?: LongFrameScript[];
}
