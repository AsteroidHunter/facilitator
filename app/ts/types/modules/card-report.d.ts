// the globals card-report.js sets on window, for the pages that load it: the
// reporter a page starts once, the word for what it is doing, what the watchdog
// knows, and a page's own reports. global, types only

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

declare var startReporter: (name: string, options?: { phoneHistory?: boolean }) => void;
declare var noteDoing: (what: unknown) => void;
declare var reportWho: () => { window: string; doing: string };
declare var reportPulse: () => ReportPulse;
declare var reportNotice: (report: object) => void;
declare var reportProblem: ReportProblem;
declare var phoneHistory: PhoneHistory | undefined;
