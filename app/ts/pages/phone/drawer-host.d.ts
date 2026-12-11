// what the phone page's magic box drawer (8-magic-box-drawer.ts) reads from the rest of
// the page: the phone's own script (6-phone.ts) and card-logic.js. the drawer wraps seven
// of the page's functions by assigning to them (apply, select, deselect, openDrawer,
// reachCards, runMenu, fitList). a script may: a function declared at the top of a
// classic script is a variable of the page's. typescript refuses it for a function it
// sees declared, so the drawer is checked in a project of its own (tsconfig.drawer.json),
// which knows these names by the declarations in drawer-page.d.ts, and the page's own
// project holds each of them to the type the page's code gives it (drawer-check.d.ts).
// pages only, global, types only
interface PhoneDrawerHost {
  magicView: (el: MagicBoxElement, hooks?: MagicHooks) => MagicViewMade;
  magicSign: (view: MagicViewMade, on: boolean, share: number | null) => void;
  magicBodyRead: (url: string, init: RequestInit, onShare: (share: number | null) => void) => Promise<MagicBody | null>;
  cardPictureShown: CardPictureView | null;
  trailPhone: <K extends keyof InputTrail>(action: K, ...args: Parameters<InputTrail[K]>) => ReturnType<InputTrail[K]> | undefined;
  activityTouch: () => void;
  phoneBoxSounds: (on: boolean) => void;
  tickets: HTMLElement;
  drawerOpen: () => boolean;
  homeOpen: boolean;
  lastState: PhoneBoard | null;
  shownId: string | null;
  activeProject: string;
  closeDrawer: () => void;
  nearbyCards: () => { build: Set<string>; keep: Set<string>; };
  reachCards: () => void;
  menuOut: () => HTMLElement | null;
  fitList: (now?: boolean | undefined, idle?: boolean | undefined) => void;
  appliedObstruction: boolean | undefined;
  appliedTop: number | null;
  appliedVvHeight: number | null;
  CARD_PICTURE_MS: 300;
  CARD_PICTURE_EASE: "cubic-bezier(0.25, 1, 0.5, 1)";
  cardPictureStill: (win: Window) => boolean;
  cardPictureTurn: (going: Animation | null | undefined) => number;
  boxSeen: (box: HTMLElement, parts: BoxParts) => BoxSeen;
  boxLanded: (box: HTMLElement, parts: BoxParts) => BoxSeen;
  boxGlides: (parts: BoxParts) => boolean;
  boxGlide: (box: HTMLElement, parts: BoxParts, from: BoxSeen, to: BoxSeen | null, time: KeyframeAnimationOptions) => Animation[];
  imeKey: (e: KeyboardEvent) => boolean;
  cardShortcut: (event: KeyboardEvent, scope?: string) => { action: "diagnostic" | "navigate" | "plainNavigate" | "drawerWalk" | "cardsDrawer" | "boxDrawer" | "history" | "place" | "magicJump" | "create" | "tab" | "home" | "cardTrail" | "escape" | "enter" | "unfold" | "advance" | "random" | "sectionChord" | "drawerSection" | "bubble" | "pin" | "responseScroll"; value: string | number | true; } | null;
  poll: () => Promise<void | null>;
  listMoving: () => boolean;
  showMenu: (panel: HTMLElement, release?: boolean | undefined) => void;
  tikwin: HTMLElement;
  cardPane: HTMLElement;
  renderTickets: (state: PhoneBoard, action?: string, shown?: boolean) => void;
  stopList: () => void;
  ticketDrawerRun: number;
  LIST_KEYED: boolean;
  LIST_CALM: MediaQueryList | null;
  settleTicketDrawer: () => void;
  listDrop: number;
  menuTravel: (panel: HTMLElement) => number;
  menuSign: (panel: HTMLElement) => 1 | -1;
  listSpring: (from: number, to: number, speed: number, px: number, quick?: boolean) => PhoneListRun | null;
  listLift: number;
  LIST_FADE_TOP: 0.999;
  tikArrows: HTMLElement[];
  listPlay: Animation[];
  listRun: PhoneListRun | null;
  boxFading: boolean;
  apply: (state: PhoneBoard) => void;
  select: (id: string, opts?: { browse?: boolean | undefined; hop?: boolean | undefined; } | null | undefined) => void;
  deselect: () => void;
  openDrawer: () => void;
  listSlack: () => number;
  runMenu: (panel: HTMLElement, v: number, release: boolean | undefined, speed?: number) => void;
  editing: () => boolean | undefined;
  applyShell: (obstructed: boolean | undefined, top: number, height: number, base: number) => void;
  pullGoing: () => boolean;
  turnsGoing: () => boolean;
  phoneShortcutActions: ShortcutActions;
  menuShortcutActions: ShortcutActions;
  drawerPane: () => HTMLElement | null;
  page: HTMLElement;
  listRoom: number;
  listLiftAt: () => number;
}
// the rest of what the drawer passes on to the page's runMenu as it wraps it
type PhoneMenuRest = Parameters<PhoneDrawerHost["runMenu"]> extends [unknown, unknown, ...infer R] ? R : never;
// two types are the same type (each the other, any only where the other is any), and a
// type that must be true
type PhoneDrawerSame<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type PhoneDrawerHeld<T extends true> = T;
