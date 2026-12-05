// the page's side of the drawer's own project (drawer-host.d.ts says why): the one name
// the phone's script reads from the drawer, declared as the drawer declares it, and each
// name the drawer reads from the page held to the type the page's own code gives it, so
// that a change on either side the declarations do not follow fails here. pages only,
// global, types only
declare const PB: PhoneMagicBox;
type PhoneDrawerReal = {
  magicView: typeof magicView;
  magicSign: typeof magicSign;
  magicBodyRead: typeof magicBodyRead;
  cardPictureShown: typeof cardPictureShown;
  trailPhone: typeof trailPhone;
  activityTouch: typeof activityTouch;
  phoneBoxSounds: typeof phoneBoxSounds;
  tickets: typeof tickets;
  drawerOpen: typeof drawerOpen;
  homeOpen: typeof homeOpen;
  lastState: typeof lastState;
  shownId: typeof shownId;
  activeProject: typeof activeProject;
  closeDrawer: typeof closeDrawer;
  nearbyCards: typeof nearbyCards;
  reachCards: typeof reachCards;
  menuOut: typeof menuOut;
  fitList: typeof fitList;
  appliedObstruction: typeof appliedObstruction;
  appliedTop: typeof appliedTop;
  appliedVvHeight: typeof appliedVvHeight;
  CARD_PICTURE_MS: typeof CARD_PICTURE_MS;
  CARD_PICTURE_EASE: typeof CARD_PICTURE_EASE;
  cardPictureStill: typeof cardPictureStill;
  cardPictureTurn: typeof cardPictureTurn;
  boxSeen: typeof boxSeen;
  boxLanded: typeof boxLanded;
  boxGlides: typeof boxGlides;
  boxGlide: typeof boxGlide;
  imeKey: typeof imeKey;
  cardShortcut: typeof cardShortcut;
  poll: typeof poll;
  listMoving: typeof listMoving;
  showMenu: typeof showMenu;
  tikwin: typeof tikwin;
  cardPane: typeof cardPane;
  renderTickets: typeof renderTickets;
  stopList: typeof stopList;
  ticketDrawerRun: typeof ticketDrawerRun;
  LIST_KEYED: typeof LIST_KEYED;
  LIST_CALM: typeof LIST_CALM;
  settleTicketDrawer: typeof settleTicketDrawer;
  listDrop: typeof listDrop;
  menuTravel: typeof menuTravel;
  menuSign: typeof menuSign;
  listSpring: typeof listSpring;
  listLift: typeof listLift;
  LIST_FADE_TOP: typeof LIST_FADE_TOP;
  tikArrows: typeof tikArrows;
  listPlay: typeof listPlay;
  listRun: typeof listRun;
  boxFading: typeof boxFading;
  apply: typeof apply;
  select: typeof select;
  deselect: typeof deselect;
  openDrawer: typeof openDrawer;
  listSlack: typeof listSlack;
  runMenu: typeof runMenu;
  editing: typeof editing;
  applyShell: typeof applyShell;
  pullGoing: typeof pullGoing;
  turnsGoing: typeof turnsGoing;
  phoneShortcutActions: typeof phoneShortcutActions;
  menuShortcutActions: typeof menuShortcutActions;
  drawerPane: typeof drawerPane;
  page: typeof page;
  listRoom: typeof listRoom;
  listLiftAt: typeof listLiftAt;
};
// the names whose declaration in drawer-host.d.ts is not the type the page gives them
type PhoneDrawerDiffers = { [K in keyof PhoneDrawerHost]: PhoneDrawerSame<PhoneDrawerReal[K], PhoneDrawerHost[K]> extends true ? never : K }[keyof PhoneDrawerHost];
type PhoneDrawerChecked = PhoneDrawerHeld<[PhoneDrawerDiffers] extends [never] ? true : PhoneDrawerDiffers>;
