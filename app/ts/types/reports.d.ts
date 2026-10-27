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

// fetch's first argument as the reporter reads it: a URL object has no url of its own
type FetchInput = string | Request | (URL & { url?: undefined });

// one field of the phone's history: a fixed word, a flag or a bounded number
type HistoryValue = string | number | boolean | null | undefined;
// a history's fields as clean() keeps them
type HistoryFields = Record<string, HistoryValue>;
// one event of the phone's history (append): what it is, when it happened, and its fields
interface HistoryEvent {
  event: string;
  time: number;
  [field: string]: HistoryValue;
}
// an event as an incident carries it: at, in ms from the mark, in place of time
interface IncidentEvent {
  event: string;
  at: number;
  [field: string]: HistoryValue;
}
// a compact timing row: a clock time, a kind, a surface and numbers, and its place in order
type TimingRow = (number | string)[] & { serial?: number };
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
  timing?: { lost: number; longtasks: boolean; rows: TimingRow[] };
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
  capability(value: unknown): void;
  mark(...what: unknown[]): Promise<{ status: string }>;
  noScroll(...what: unknown[]): boolean;
  problem(kind: string, message: string): void;
  freeze(late: number): void;
  hide(): void;
}
// one of the live line's moments in a line report (lineCount): when, which, how long it
// took and whether the phone was online, and for a line lost, why
interface LineStreamItem {
  at: number;
  event: string;
  ms: number;
  online: boolean;
  why?: string;
}
