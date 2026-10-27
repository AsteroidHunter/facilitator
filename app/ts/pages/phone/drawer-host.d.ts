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
  magicView: (el: any, hooks?: MagicHooks) => MagicView;
  cardPictureShown: any;
  tickets: HTMLElement;
  drawerOpen: () => boolean;
  homeOpen: boolean;
  lastState: any;
  shownId: any;
  activeOwner: string;
  closeDrawer: () => void;
  nearbyCards: () => { build: Set<unknown>; keep: Set<unknown>; };
  reachCards: () => void;
  menuOut: () => HTMLElement;
  fitList: (now?: any) => void;
  CARD_PICTURE_MS: 300;
  CARD_PICTURE_EASE: "cubic-bezier(0.25, 1, 0.5, 1)";
  cardPictureStill: (win: any) => boolean;
  cardPictureTurn: (going: any) => number;
  imeKey: (e: any) => any;
  poll: () => any;
  listMoving: () => boolean;
  showMenu: (panel: any, release?: any) => void;
  tikwin: HTMLElement;
  cardPane: HTMLElement;
  renderTickets: (state: any, action?: string, shown?: boolean) => void;
  stopList: () => void;
  ticketDrawerRun: number;
  LIST_KEYED: boolean;
  LIST_CALM: MediaQueryList;
  settleTicketDrawer: () => void;
  listDrop: number;
  menuTravel: (panel: any) => any;
  menuSign: (panel: any) => 1 | -1;
  listSpring: (from: any, to: any, speed: any, px: any) => { from: any; to: any; ms: number; ease: string; points: any[][]; at: (t: any) => any; velocity: (t: any) => number; };
  listLift: number;
  LIST_FADE_TOP: 0.999;
  tikArrows: HTMLElement[];
  listPlay: any[];
  listRun: any;
  apply: (state: any) => void;
  select: (id: any, opts?: any) => void;
  deselect: () => void;
  openDrawer: () => void;
  listSlack: () => number;
  runMenu: (panel: any, v: any, release: any, speed?: number) => void;
  pullGoing: () => boolean;
  phoneShortcutActions: ShortcutActions;
  menuShortcutActions: ShortcutActions;
  drawerPane: () => HTMLElement;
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
