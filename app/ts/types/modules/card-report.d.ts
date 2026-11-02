// the globals card-report.js sets on window, for the pages that load it: the
// reporter a page starts once, the word for what it is doing, what the watchdog
// knows, and a page's own reports. global, types only

declare var startReporter: (name: string, options?: { phoneHistory?: boolean; inputTrail?: boolean }) => void;
declare var noteDoing: (what: unknown) => void;
declare var reportWho: () => { window: string; doing: string };
declare var reportPulse: () => ReportPulse;
declare var reportNotice: (report: object) => void;
declare var reportProblem: ReportProblem;
declare var phoneHistory: PhoneHistoryMoves | undefined;
declare var inputTrail: InputTrailMoves | null | undefined;
