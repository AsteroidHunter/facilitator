// the globals card-report.js sets on window, for the pages that load it: the
// reporter a page starts once, the word for what it is doing, what the watchdog
// knows, a page's own reports, and the magic box's moves it times. global, types only

declare var startReporter: (name: string, options?: { phoneHistory?: boolean; inputTrail?: boolean }) => void;
declare var noteDoing: (what: unknown) => void;
declare var reportWho: () => { window: string; doing: string };
declare var reportPulse: () => ReportPulse;
declare var reportNotice: (report: object) => void;
declare var reportProblem: ReportProblem;
// a magic box's move, timed so a stall in it writes one line naming what ran (what: open or close, how: words or glides)
declare var watchMove: (move: Animation, what: string, how: string, waits?: boolean) => void;
declare var phoneHistory: PhoneHistoryMoves | undefined;
declare var inputTrail: InputTrailMoves | null | undefined;
