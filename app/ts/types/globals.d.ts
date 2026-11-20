// what the server writes in front of a script it serves, what the pages hang on
// window and read off it, and the browsers' own extras the pages ask about. the
// globals each page module sets are in modules/, one file per module, so a page's
// project names exactly the modules the page loads. pages only, global, types only

// written in front of board-settings.js (_get_board_settings_js): the board's
// settings, the background colour the board starts from and, while no profile is
// kept, that the onboarding is up
declare var BOARD_SETTINGS: SettingsAnswer | undefined;
declare var BOARD_BGCOLOR_DEFAULT: string | undefined;
declare var BOARD_ONBOARDING: boolean | undefined;
// written in front of compose-format.js (_get_compose_format): the board's choice
// for formatting while typing
declare var COMPOSE_FORMAT_DEFAULT: boolean | undefined;

// the board's settings store, on a page the server wrote them in front of
// board-settings.js for (index.html, page.html); a page without one keeps its
// settings in its browser's own storage
declare var boardSettings: BoardSettingsStore | undefined;
// the phone page inside the Mac's narrow view is not the one on show (Window's
// macPhoneInactive below), read through globalThis by card-logic.js's draftSave
declare var macPhoneInactive: boolean | undefined;

interface Window {
  // card-logic.js's page guard is on (installCardPageGuard)
  cardPageGuardInstalled?: boolean;
  // the page hands its keys to the folder picker while it is open (card-logic.js,
  // page.html)
  folderPickerKeys?: boolean;
  // the Mac board's test of the Chrome shortcuts it blocks (index.html), which the
  // folder picker asks of its own window or of the board around the phone view
  chromeShortcutBlocked?: (e: KeyboardEvent) => boolean;
  // card-logic.js's way to let one download link past its link guard
  clickDownload?: (link: HTMLAnchorElement) => void;
  // hover-labels.js has put its listeners on this window
  hoverLabelsInstalled?: boolean;
  // the phone's web font sheets, each settled when it has landed or failed (m.html)
  webFontSheets?: Promise<unknown[]>;
  // the phone page inside the Mac's narrow view is not the one on show
  macPhoneInactive?: boolean;
  // the Mac board's host of its narrow view, and the project the board is locked
  // to (index.html)
  macPhoneHost?: PhoneViewHost;
  macPhoneProject?: string | null;
  // the Facilitator app's bridge into its board window (board-preload.js): Restart now, for the
  // downloaded update's ready box, answers "restarting", "kept" or "none" (see updateView); Check for
  // Updates, for Settings' row, answers with the line the check came to (see updateCheckRow); Open at Login, for
  // Settings' first row, reads and sets the setting the app's menus show (see loginRow); Phone setup, for the bar's phone
  // button and a row of General, opens the app's setup screen with the phone's steps in it, or answers "ask" for a phone not set up
  // yet, which the page asks about first (see phoneSetupItems)
  facilitatorApp?: { restartForUpdate(): Promise<string | null>; checkForUpdates?(): Promise<{ line?: string } | null>; login?: AppLoginBridge; signIn?: AgentSignInBridge;
    phoneSetup?(confirmed?: boolean): Promise<string> };
  // the shared sign-in box, which the first Sign in on an agent's row has the app hand over and puts into
  // this page (card-logic.js, agentSignInRows)
  FacilitatorSignInBox?: AgentSignInBoxApi;
  // the onboarding's answers, held until they are saved (onboarding.html)
  onboardingProfile?: { name: string | null; email: string | null; work: string | null; timeZone: string | null };
  // safari's own name for the audio context, before it had the standard one
  webkitAudioContext?: typeof AudioContext;
  // the Mac board's narrow view, read off its parent by the phone page inside it
  // (mac-phone-view.js, m.html)
  MacPhoneView?: MacPhoneViewApi;
}

// a function that keeps its own timer on itself, set inside its own body, where
// typescript sees no property declared (projNote in index.html and page.html)
type TimedNote = ((msg: string) => void) & { t?: number };

// a date the pages subtract from another: the language subtracts dates by their time in
// milliseconds, and typescript allows arithmetic only on numbers
type DateValue = Date & number;

// the pages read the property a css transition moves off any of an element's animations
// (getAnimations): a CSSTransition names it, and any other animation reads undefined
interface Animation {
  readonly transitionProperty?: string;
}

// Error makes its message a string, whatever it is handed: the pages hand it an http
// status
interface ErrorConstructor {
  new (message?: string | number, options?: ErrorOptions): Error;
  (message?: string | number, options?: ErrorOptions): Error;
}

interface Navigator {
  // safari's: the page runs from the home screen
  standalone?: boolean;
  // safari's audio session (17 and later): what kind of sound the page plays, which
  // decides whether it plays through silent mode
  audioSession?: { type: string };
  // chromium's client hints, where the browser has them
  userAgentData?: { platform?: string; mobile?: boolean; brands?: { brand: string; version: string }[] };
  // the network information api's, where the browser has it (not safari): the kind
  // of network the device is on
  readonly connection?: { readonly type?: string };
}

// the pages hand parseFloat a number where a style is empty (vcs.paddingTop || 0), which
// it reads as the number's own words
declare function parseFloat(string: string | number): number;
// what Chrome alone has, read where it is there: the JS heap's size, and whether the tab
// was discarded before this load (the board's page note, pageNoteHeap and pageNoteFind)
interface Performance {
  readonly memory?: { readonly usedJSHeapSize: number };
}
interface Document {
  readonly wasDiscarded?: boolean;
}
// and a store a number or a flag to keep, which it keeps as its words (String(value))
interface Storage {
  setItem(key: string, value: unknown): void;
}
// and an element a number to set as an attribute, which it sets as its words (the marks
// home-widgets.js moves onto a day of the line: setAttribute("cx", p.x))
interface Element {
  setAttribute(qualifiedName: string, value: string | number): void;
}

// the pages clear a timer by a handle that is null while no timer runs (let timer:
// number | null = null): the browser reads null as the handle 0, which is no timer, as it
// does a handle it is not handed
declare function clearTimeout(id: number | null | undefined): void;
declare function clearInterval(id: number | null | undefined): void;

// and a value that may be missing (null or undefined) to look for among the members of an
// array or a set that holds none: includes and has answer false and indexOf -1, as they do
// for any value that is no member (TICKET_VIEWS.includes(view) with a view read off
// storage, page.html's validActiveProjectIds.has(activeProject) while the server names no lane)
interface Array<T> {
  includes(searchElement: T | null | undefined, fromIndex?: number): boolean;
  indexOf(searchElement: T | null | undefined, fromIndex?: number): number;
}
interface Set<T> {
  has(value: T | null | undefined): boolean;
}

// and JSON.parse what a store answers for a key it has not got (null), which it reads as
// the words "null" and so answers null (home-widgets.js's readCache:
// JSON.parse(store.getItem(key))); it answers any, as its own form does
interface JSON {
  parse(text: string | null): any;
}
// and Object.hasOwn a key that may be missing (undefined), which it reads as the words
// "undefined", a key no table the pages ask has (card-markdown.js's attachmentInfo, with
// the extension of a name that has none)
interface ObjectConstructor {
  hasOwn(o: object, v: PropertyKey | undefined): boolean;
}
