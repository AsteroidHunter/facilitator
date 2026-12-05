// the parked scripts' own names and shapes (quick-note.ts, right-toolbar.ts and the
// right toolbar's page script), checked against the board page's files, in which they
// ran and to which they come back. pages only, global, types only

// ---- the quick note (quick-note.ts)

// the quick note's flag, set while its overlay is up and read by the board's keys
// (boardKeysLive). it went out of index.html with the quick note, beside setOpen, and
// comes back with it
declare var qnOpen: boolean;

// a card's parts on the board (els[id]), with the quick note's chip in its top bar,
// made the first time the card has a note attached (syncQuickNoteChip)
interface CardParts {
  qnchip?: HTMLButtonElement;
}

// ---- the right toolbar (right-toolbar.ts)

// window.railTool: opens a tool's panel and focuses its room, shuts it, or toggles it,
// and names the tool open now ("" for none). a button's data-tool may be missing, which
// shuts the panel
interface RailTool {
  open(tool: string | undefined): void;
  close(): void;
  toggle(tool: string | undefined): void;
  readonly current: string;
}
interface Window {
  railTool: RailTool;
}
// #railpanel (right-toolbar.html): its rooms are the html elements in it, one per tool
interface RailPanel extends HTMLElement {
  readonly children: HTMLCollectionOf<HTMLElement>;
}

// ---- the notes panel (right-toolbar.ts)

// the names of the panel's icons (NP_ICONS)
type NpIconName = "search" | "close" | "list" | "grid" | "sort" | "add" | "back" | "more" | "trash" | "copy" | "up" |
  "down" | "tick";
// the note open in the editor: its own session, and the note it was opened on (none for
// a new one)
interface NotesEditor {
  s: QuickNoteSession;
  from: string | null | undefined;
}
// a note deleted since the page loaded, as command Z writes it back
interface NotesDeleted {
  text: string;
  card: string | null;
}
// find in note: where each match starts in the words, and the current one
interface NotesFind {
  at: number;
  hits: number[];
}
// how the notes are drawn again (npRender, npRefresh): still, with no motion, and
// fresh, waiting out a reading under way to take one of its own
interface NotesRedraw {
  still?: boolean;
  fresh?: boolean;
}
// the panel (np): what it holds, and the parts npBuild makes the first time the tool
// opens. every part is read only once the panel is built, so the panel is typed with its
// parts where it is declared
interface NotesPanel {
  built: boolean;
  notes: QuickNote[];
  sig: string;
  q: string;
  cards: Map<string, HTMLDivElement>;
  drawn: boolean;
  view: string;
  sort: string;
  dir: string;
  ed: NotesEditor | null;
  moving: boolean;
  sheet: string;
  deleted: NotesDeleted[];
  find: NotesFind | null;
  fetching: Promise<void> | null;
  // the element that had the focus when a sheet opened, given it back as the sheet shuts
  sheetReturn?: Element | null;
  root: HTMLDivElement;
  qEl: HTMLInputElement;
  clearEl: HTMLButtonElement;
  viewEl: HTMLButtonElement;
  sortEl: HTMLButtonElement;
  scrollEl: HTMLDivElement;
  gridEl: HTMLDivElement;
  fabEl: HTMLButtonElement;
  dimEl: HTMLDivElement;
  edEl: HTMLDivElement;
  etopEl: HTMLDivElement;
  hlEl: HTMLDivElement;
  hlIn: HTMLDivElement;
  taEl: HTMLTextAreaElement;
  ebotEl: HTMLDivElement;
  echipEl: HTMLButtonElement;
  moreEl: HTMLButtonElement;
  findEl: HTMLDivElement;
  fqEl: HTMLInputElement;
  fupEl: HTMLButtonElement;
  fdownEl: HTMLButtonElement;
  scrimEl: HTMLDivElement;
  sheetEl: HTMLDivElement;
}
