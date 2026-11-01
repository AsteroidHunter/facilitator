// the rest of the phone page as its magic box drawer sees it in the drawer's own project
// (drawer-host.d.ts says why): each name declared as the page declares it, a function as
// the variable of the page's it is, with the type the page's own project holds it to.
// and the one name the page's script reads from the drawer, held to the type the page's
// project knows it by (drawer-check.d.ts). pages only, global, types only
declare var magicView: PhoneDrawerHost["magicView"];
declare let cardPictureShown: PhoneDrawerHost["cardPictureShown"];
declare const tickets: PhoneDrawerHost["tickets"];
declare var drawerOpen: PhoneDrawerHost["drawerOpen"];
declare let homeOpen: PhoneDrawerHost["homeOpen"];
declare let lastState: PhoneDrawerHost["lastState"];
declare let shownId: PhoneDrawerHost["shownId"];
declare let activeOwner: PhoneDrawerHost["activeOwner"];
declare var closeDrawer: PhoneDrawerHost["closeDrawer"];
declare var nearbyCards: PhoneDrawerHost["nearbyCards"];
declare var reachCards: PhoneDrawerHost["reachCards"];
declare var menuOut: PhoneDrawerHost["menuOut"];
declare var fitList: PhoneDrawerHost["fitList"];
declare const CARD_PICTURE_MS: PhoneDrawerHost["CARD_PICTURE_MS"];
declare const CARD_PICTURE_EASE: PhoneDrawerHost["CARD_PICTURE_EASE"];
declare const cardPictureStill: PhoneDrawerHost["cardPictureStill"];
declare var cardPictureTurn: PhoneDrawerHost["cardPictureTurn"];
declare var imeKey: PhoneDrawerHost["imeKey"];
declare var cardShortcut: PhoneDrawerHost["cardShortcut"];
declare var poll: PhoneDrawerHost["poll"];
declare var listMoving: PhoneDrawerHost["listMoving"];
declare var showMenu: PhoneDrawerHost["showMenu"];
declare const tikwin: PhoneDrawerHost["tikwin"];
declare const cardPane: PhoneDrawerHost["cardPane"];
declare var renderTickets: PhoneDrawerHost["renderTickets"];
declare var stopList: PhoneDrawerHost["stopList"];
declare let ticketDrawerRun: PhoneDrawerHost["ticketDrawerRun"];
declare const LIST_KEYED: PhoneDrawerHost["LIST_KEYED"];
declare const LIST_CALM: PhoneDrawerHost["LIST_CALM"];
declare var settleTicketDrawer: PhoneDrawerHost["settleTicketDrawer"];
declare let listDrop: PhoneDrawerHost["listDrop"];
declare var menuTravel: PhoneDrawerHost["menuTravel"];
declare var menuSign: PhoneDrawerHost["menuSign"];
declare var listSpring: PhoneDrawerHost["listSpring"];
declare let listLift: PhoneDrawerHost["listLift"];
declare const LIST_FADE_TOP: PhoneDrawerHost["LIST_FADE_TOP"];
declare const tikArrows: PhoneDrawerHost["tikArrows"];
declare let listPlay: PhoneDrawerHost["listPlay"];
declare let listRun: PhoneDrawerHost["listRun"];
declare var apply: PhoneDrawerHost["apply"];
declare var select: PhoneDrawerHost["select"];
declare var deselect: PhoneDrawerHost["deselect"];
declare var openDrawer: PhoneDrawerHost["openDrawer"];
declare let listSlack: PhoneDrawerHost["listSlack"];
declare var runMenu: PhoneDrawerHost["runMenu"];
declare var pullGoing: PhoneDrawerHost["pullGoing"];
declare const phoneShortcutActions: PhoneDrawerHost["phoneShortcutActions"];
declare const menuShortcutActions: PhoneDrawerHost["menuShortcutActions"];
declare var drawerPane: PhoneDrawerHost["drawerPane"];
declare const page: PhoneDrawerHost["page"];
declare let listRoom: PhoneDrawerHost["listRoom"];
declare let listLiftAt: PhoneDrawerHost["listLiftAt"];
type PhoneDrawerBoxHeld = PhoneDrawerHeld<PhoneDrawerSame<typeof PB, PhoneMagicBox>>;
