// the server's json as the pages read it, by the server's own field names (app/server.py).
// a field the server sometimes leaves out is optional. data shapes only: the tests'
// project reads this file too. global, types only

// a card's colour and place, the machine's state through the shelf mask (_shown)
type CardShownState = "new" | "queued" | "yours" | "working" | "note" | "done" | "parked";

// where a card sits, as the bin, the links and the search name it (_section_name)
type CardSection = "doing" | "docked" | "deferred" | "done";

// where a queued message stands with the agent (_pending_states)
type PendingState = "sent" | "delivered";

// who sent a message when it was not the reader (_sender): only "agent" today
interface MessageSender {
  by?: "agent";
  agent?: string;
}

// one message a completed reply was given (_answered_out)
interface AnsweredMessage extends MessageSender {
  text: string;
  ts: number;
}

// a card's magic box, only on a card that has one: whether it is open, what it holds
// and its revision (box["magic"]); a page its agent named a widget carries the widget's
// name and its record's revision (wrev), which moves with every message and answer
interface CardMagic {
  open: boolean;
  kind: string;
  rev: number;
  ts?: number;
  widget?: string;
  wrev?: number;
}

// a card as /state carries it (_ui_state)
interface BoardBox {
  id: string;
  bucket: string;
  title: string;
  // the full text, kept for older readers; the variants below are what pages read
  reply: string;
  replyFull: string;
  replyShort: string;
  done: boolean;
  replies: number;
  olderReplies: number;
  ball: string;
  docked: boolean;
  parked: boolean;
  dockedTs: number;
  parkedTs: number;
  doneTs: number;
  ts: number;
  context: string;
  owner: string;
  pending: number;
  pendingTexts: string[];
  pendingStamps: number[];
  pendingBy: ("agent" | null)[];
  pendingStates: PendingState[];
  notedTexts: string[];
  ws: unknown;
  task: unknown;
  worktree: string;
  agentTs: number;
  agent: string;
  replyKind: string;
  replyId: string;
  replyTs: number;
  answered: AnsweredMessage[] | null;
  seen: number;
  turnTs: number;
  engine: string;
  writing: boolean;
  bg: boolean;
  state: CardShownState;
  testing: boolean;
  queuePos: number;
  magic?: CardMagic;
}

// a project lane (_post_project): its id, name and folder, and the server it is on
interface BoardProject {
  id: string;
  name: string;
  dir: string;
  server?: string | null;
  git?: unknown;
}

// the one tab bar both pages draw: the lane order and the lanes that are closed
interface BoardTabs {
  order: string[];
  closed: string[];
}

// a lane's agent as the row tag reads it
interface LaneAgent {
  name: string;
  alive: boolean;
  offrecord?: boolean;
}

// each server's link: whether it is up, and whether its projects are faded (_remote_reading)
interface RemoteServer {
  name: string;
  up: boolean;
  faded: boolean;
}
interface RemoteReading {
  servers: Record<string, RemoteServer>;
}

// the update on every reading while there is one (_update_reading)
interface UpdateReading {
  running?: boolean;
  offer?: string;
  version?: string;
}

// a quick note without its words (_quicknote_meta)
interface QuickNoteMeta {
  id: string;
  card: string | null;
  created: number;
  updated: number;
}
// a quick note with its words, as /quicknotes answers it (_get_quicknotes)
interface QuickNote extends QuickNoteMeta {
  text: string;
}

// the whole board, as /state answers it (_ui_state, _get_state)
interface BoardState {
  boxes: BoardBox[];
  rev: number;
  settingsRev: number;
  now: number;
  pwd: string;
  pwds: Record<string, string>;
  projects: BoardProject[];
  remote: RemoteReading;
  phoneOff?: unknown;
  busy: Record<string, string | null>;
  queued: number;
  title: string;
  imagePanelLane: string;
  spotifyClientId: string;
  navigatorLanes: string[];
  tabs: BoardTabs;
  listening: Record<string, boolean>;
  everListened: Record<string, unknown>;
  workspaces: Record<string, unknown>;
  pages: Record<string, unknown>;
  quicknotes?: QuickNoteMeta[];
  listenerGap: Record<string, number>;
  agents: Record<string, LaneAgent>;
  onboarding?: boolean;
  update?: UpdateReading;
  // the run a lean reading came from (_desk_reading)
  epoch?: string;
}

// a lean /state answer built on the reading a page holds (_desk_reading, _phone_delta)
interface BoardDelta {
  delta: number;
  rev: number;
  epoch: string;
  count: number;
  gone?: string[];
  after?: Record<string, string>;
  ids?: string[];
  keys?: string[];
  set: Partial<BoardState>;
  boxes: BoardBox[];
}

// a card as the phone's reading carries it (_phone_box)
interface PhoneBox {
  id: string;
  bucket: string;
  title: string;
  replyFull: string;
  done: boolean;
  replies: number;
  olderReplies: number;
  ball: string;
  docked: boolean;
  dockedTs: number;
  parked: boolean;
  ts: number;
  owner: string;
  parkedTs: number;
  doneTs: number;
  pending: number;
  pendingTexts: string[];
  pendingStamps: number[];
  pendingOps: (string | null)[];
  pendingBy: ("agent" | null)[];
  pendingStates: PendingState[];
  notedTexts: string[];
  agentTs: number;
  agent: string;
  seen: number;
  turnTs: number;
  replyKind: string;
  replyId: string;
  replyTs: number;
  answered: AnsweredMessage[] | null;
  writing: boolean;
  bg: boolean;
  state: CardShownState;
  magic?: CardMagic;
  testing: boolean;
  queuePos: number;
}

// whether an operation the phone sent landed (_op_status)
interface OpStatus {
  status: "unknown" | "applied";
  kind?: string;
  box?: string | null;
  result?: Record<string, unknown>;
}

// the live section on every phone reading (_live_section)
interface PhoneLive {
  listening: Record<string, boolean>;
  listenerGap: Record<string, number>;
  agents: Record<string, LaneAgent>;
  remote: RemoteReading;
}

// the phone's reading, /m/state (_phone_state); the cards, the order's changes and
// the board's fields come only when it changed
interface PhoneState {
  rev: number;
  changed: boolean;
  now: number;
  incidentSchema: number;
  version: string;
  live: PhoneLive;
  title?: string;
  tabs?: BoardTabs;
  pwds?: Record<string, string>;
  projects?: BoardProject[];
  epoch?: string;
  delta?: number;
  count?: number;
  gone?: string[];
  after?: Record<string, string>;
  ids?: string[];
  ops?: Record<string, OpStatus>;
  boxes?: PhoneBox[];
}

// what an agent holding a card is handed mid-work (_get_fresh)
interface FreshMessages {
  box?: string;
  messages: string[];
  message_via: (string | null)[];
  message_by: ("agent" | null)[];
  message_agent: (string | null)[];
}

// one row of a card's conversation (_get_thread)
interface ThreadMessage extends MessageSender {
  kind: "user" | "agent" | "note";
  text: string;
  ts: number;
  replyFull?: string;
  replyShort?: string;
}
interface ThreadAnswer {
  messages: ThreadMessage[];
}

// one history page's identity, completion time and answered batch (_row_reply_meta)
interface ReplyMeta {
  id: string | null;
  ts: number;
  answered: AnsweredMessage[] | null;
}
// a card's older replies, oldest first, with each one's meta (_get_history)
interface HistoryAnswer {
  replies: string[];
  replyMeta: ReplyMeta[];
}

// a property an agent set on a card (_card_prop)
interface CardProp {
  value: string;
  ts: number;
  agent: string;
}
// one card's properties (_get_props)
interface CardProps {
  id: string;
  title: string;
  owner: string;
  section: CardSection;
  made: number | null;
  changed: number | null;
  branch: CardProp | null;
  status: CardProp | null;
}

// a card at the other end of a link (_get_links)
interface LinkRow {
  id: string;
  title: string;
  owner: string;
  section: CardSection;
  ts: number;
  agent: string;
}
interface LinksAnswer {
  box: string;
  title: string;
  links: LinkRow[];
  backlinks: LinkRow[];
}
// every link on the board and the cards at their ends (_get_links_all)
interface AllLinksAnswer {
  now: number;
  cards: (Omit<CardProps, "id"> & { id: string })[];
  links: { from: string; to: string; ts: number; agent: string }[];
}

// what a page is told of the board's settings (_settings_answer), also written in
// front of board-settings.js as BOARD_SETTINGS
interface SettingsAnswer {
  rev: number;
  values: Record<string, string>;
  // a write's answer (POST /settings): taken, and for a browser's one-time copy whether
  // it was the one the board kept
  ok?: boolean;
  seeded?: boolean;
}

// the person's profile (_profile_answer)
interface ProfileAnswer {
  name: string | null;
  email: string | null;
  emailYes: boolean | null;
  work: string | null;
  timeZone: string | null;
  picture: string | null;
  complete: boolean;
}

// one day of the token counts, oldest first, every day present (tokens.py, daily):
// its total, the four kinds and each tool's share
interface TokenDay {
  date: string;
  total: number;
  input: number;
  cache_write: number;
  cache_read: number;
  output: number;
  claude: number;
  codex: number;
}
// /tokens/daily (_get_tokens_daily): the days, their sums, whether each tool's logs
// were found, and the day the board first ran (null while it is not known)
interface TokensDaily {
  days: TokenDay[];
  total: number;
  kinds: { input: number; cache_write: number; cache_read: number; output: number };
  tools: { claude: number; codex: number };
  found: { claude: boolean; codex: boolean };
  installed: string | null;
}

// one limit window as a percent used and when it resets (limits.py, settle)
interface LimitWindow {
  used: number;
  resets: number | null;
}
// /limits (limits.py, answer): each tool that has a window to show, when codex was
// last read, the clock's own time and whether a renewal is running
interface LimitsAnswer {
  claude?: { five_hour?: LimitWindow; weekly?: LimitWindow };
  codex?: { five_hour?: LimitWindow; weekly?: LimitWindow };
  fetched: number | null;
  now: number;
  refreshing: boolean;
}

// what a card's magic box holds, for the page (_get_magic_body)
interface MagicBody {
  box: string;
  open: boolean;
  kind: string;
  title: string;
  rev: number;
  src?: string;
  text?: string;
  html?: string;
  url?: string;
  shown?: string;
  reason?: string;
  preview?: unknown;
  widget?: string;
}

// a widget's record, for the page showing it (_get_magic_widget): the card, the widget's
// name, the box's revision and the record's, what was said in it and its revision, and
// the widget's own memory and its revision
interface MagicWidgetRecord {
  box: string;
  widget: string;
  rev: number;
  wrev: number;
  thread: unknown[];
  trev: number;
  state: unknown;
  srev: number;
}
