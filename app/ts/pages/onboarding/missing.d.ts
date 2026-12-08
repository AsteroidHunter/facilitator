// what card-logic.js reads off the page that the onboarding page does not have. each
// is declared as the board's page declares it, with why card-logic.js never reaches
// it here, or reaches it only behind a guard. global, types only

// the board's poll: card-logic.js asks for it after a test card unfolds (unfoldTicket),
// after a card is renamed (editTitle) and after a card's flag is refused (flagTell); the
// onboarding's cards are never ready to test, its titles are not edited by editTitle,
// and it has no flags
declare function poll(): unknown;
// the board's way to send a card's words (doSend): reached from a tray's held send
// (trayRelease), and the onboarding has no tray
declare function doSend(id: string, opts?: object): unknown;
// the board's ways to put a card out of sight (unselectShown, from lowerShown) and to
// close it (deselect, from selectNextCard): the onboarding calls neither path
declare function unselectShown(): void;
declare function deselect(): void;
// the card each lane was on when it was left (pickInRow): the onboarding has one lane
// and never asks for its pick
declare var lastSel: Record<string, string>;
// the board's drawing of a reading (apply) and its reporter (card-report.js): each is
// read only after typeof says it is there (flagRepaint), and the onboarding has neither
declare var apply: ((state: HostState) => void) | undefined;
declare var reportProblem: ReportProblem | undefined;
// the phone's incident history: card-logic.js reads it as window.phoneHistory?. on every
// page, and only the phone has one
declare var phoneHistory: PhoneHistory | undefined;
// the phone's input trail (card-report.js, inputTrail): the draw records (mediaTrail, mediaOn)
// read it only after typeof says it is there, and the onboarding has no trail, only the phone
declare var inputTrail: InputTrailMoves | null | undefined;
// the Mac board's white over a message waiting at the card's foot (waitAir): card-logic.js
// adds it to the band of a turn's picture (turnPicture) only after typeof says it is
// there, and the onboarding has none
declare var waitAir: ((el: Partial<CardParts>) => number) | undefined;
