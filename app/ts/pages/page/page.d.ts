// the workspace page's own shapes (page.html): what its script builds as a literal and
// fills in later. the page loads no card-logic.js, so none of host.d.ts is here. global,
// types only

// a card as the page reads it off its reading (lastState): /state's (BoardBox), or one
// of the sandbox's made-up chats (docMockChat, ?mock=1), which carries only these fields
type PageBox = Partial<BoardBox> & Pick<BoardBox, "id" | "project" | "ws" | "title" | "reply" | "ts" | "agentTs" |
  "state" | "done" | "parked" | "pendingTexts" | "pending" | "replies" | "ball">;
// a card as cardState reads it: a card of the reading, or a copy of one whose state is
// taken off (state: null), so the state is worked out again from its flags (queueState)
type PageBoxRead = Omit<PageBox, "state"> & { state?: CardShownState | null };
// a workspace as the page reads it: /state's, or the sandbox's, which has no start
// and no task it is on
type PageWorkspace = Omit<Workspace, "started" | "current"> & Partial<Pick<Workspace, "started" | "current">>;
// the page's reading of the board (lastState): /state's answer, or the sandbox's made-up
// lane (docMockBuild), which carries only its title, projects, folders, workspaces and
// cards
type PageState = Partial<Omit<BoardState, "boxes" | "workspaces">> & Pick<BoardState, "title" | "projects" | "pwds"> &
  { boxes: PageBox[]; workspaces: Record<string, PageWorkspace[]> };

// a card's parts on the page, els[id] (makeBox): its box and its line in the outline,
// its reply, the row under it and its note, the history's hidden stepper, the sent
// messages, the typing row and its send, the done and later buttons, the writing line,
// the section it stands in, its title and the outline's, its context, and its moon and
// its cross
interface PageCard {
  box: HTMLElement;
  reply: HTMLElement;
  meta: HTMLElement;
  metaNote: HTMLElement;
  histPos: HTMLElement;
  histUp: HTMLButtonElement;
  histDown: HTMLButtonElement;
  pend: HTMLElement;
  ta: HTMLTextAreaElement;
  send: HTMLButtonElement;
  donebtn: HTMLButtonElement;
  wstat: HTMLElement;
  toc: HTMLElement;
  sec: string;
  titleEl: HTMLElement;
  tocTitle: Element;
  ctx: HTMLElement;
  arc: HTMLButtonElement;
  x: HTMLButtonElement;
}
// one section of the board's cards (secEls, build): its list and its count
interface PageSection {
  list: HTMLElement;
  cnt: CountEl;
}

// a press on a project's tab (tabDrag): the lane, where the press began, what the drag
// became (reorder or tear) and whether it pulled the tab out, the tab, and once it
// slides (startReorder) the bar's tabs, the held one's place, their resting boxes, the
// bar's gap and the slot it would drop into
interface TabDrag {
  lane: string;
  x: number;
  y: number;
  mode: "reorder" | "tear" | null;
  pulled: boolean;
  el: HTMLElement;
  tabs?: Element[];
  idx?: number;
  rects?: DOMRect[];
  gap?: number;
  slot?: number;
}
// the plus tab while it chooses its folder (draft): its screen, the lane it was opened
// from (activeProject, null while the server names no lane), and whether the folder picker
// is open
interface TabDraft {
  screen: string;
  from: string | null;
  picking?: boolean;
}

// the older reply on show (hist): the card, and how many steps back from live
interface HistStep {
  id: string;
  step: number;
}

// an omni ticket's picture (omniTicket): its number, which of the three pictures, and
// where the picture is
interface OmniArt {
  number: number;
  variant: number;
  src: string;
}

// a region held to move it (dragging): the region, where the pointer holds it, the
// stage's origin, and where it is put
interface RegionDrag {
  el: Element;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  x: number;
  y: number;
}
// a press in edit mode that is not a drag yet (editPending): the region, where the
// press was, where the pointer holds it and the stage's origin
interface RegionPress {
  el: Element;
  px: number;
  py: number;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
}
// a pull on a region's edge (sizing, beginSize): the region, the edge, where the pull
// began, the region's box on the stage, its far edges, whether it moved, and the place
// and size it was given
interface RegionSizing {
  el: Element;
  dir: string;
  px: number;
  py: number;
  left: number;
  top: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
  moved: boolean;
  x?: number;
  y?: number;
  outw?: number;
  outh?: number;
}
// one of the small squares on a region's edges (handleItems): the region, the edge
// and the square
interface RegionHandle {
  el: Element;
  dir: string;
  hd: HTMLElement;
}

// a task heading of the document view, kept with the board's settings (docTasks): its
// id, its name and the chats filed under it
interface DocTask {
  id: string;
  title: string;
  boxes: string[];
}
// the store of the task headings (docTasks): each lane's key, and its list read and
// written. the lane is the page's (activeProject), which is null while the server names no
// lane, and then the key names "null", which holds no headings
interface DocTaskStore {
  key(lane: string | null): string;
  load(lane: string | null): DocTask[];
  save(lane: string | null, list: DocTask[]): void;
}
// a heading as the document draws it (docStructure): its key, its name, the chats filed
// under it, and those of them on the page on show
interface DocGroup {
  key: string;
  title: string;
  boxes: string[];
  rows: PageBox[];
}
// a chat's section in the document (docSection, docEls): the section, its title, its
// folder, its sent messages, its reply and the rule under it, and its typing line
interface DocParts {
  sec: HTMLElement;
  title: HTMLElement;
  path: HTMLElement;
  pend: HTMLElement;
  prose: HTMLElement;
  line: HTMLElement;
}

// the count of a section's cards (secEls' cnt, apply), which the page writes as a number:
// the dom writes a number into textContent as its digits
type CountEl = Omit<HTMLElement, "textContent"> & { textContent: string | number | null };

// the field the fat caret stands in (cur, trackable): a textarea, a text input or an
// editable element, of which only the first two have a selection and a value
type CaretHost = HTMLElement & Partial<Pick<HTMLInputElement, "selectionStart" | "selectionEnd" | "value">>;
// a walk over a part's text nodes alone (NodeFilter.SHOW_TEXT, textPoint): every node it
// gives is text
interface TextWalker extends TreeWalker {
  currentNode: Text;
  nextNode(): Text | null;
}
