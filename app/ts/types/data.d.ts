// the server's json as the pages read it, by the server's own field names (app/server.py).
// a field the server sometimes leaves out is optional. data shapes only: the tests'
// project reads this file too. global, types only
//
// an agent's name comes in two fields wherever the server sends one: the real name, which
// the board stores, the agents give on the board's calls (agent=) and the files and records
// use (claude-opus-5-5-xhigh-irm-19-1: model id, effort, month code, day, number; a worker's is
// its orchestrator's name, a slash, then its own name in the same form),
// and beside it, in a field named for the real one's with Shown after it, the name the
// person sees (opus-19-1, a worker's opus-19-1/sonnet-19-3; server.py _agent_shown, which is
// agent_names.shown_name). A page shows the shown one and never the real one; a name in an
// older form is made short too (opus-irm-19-3 is opus-19-3, opus-irm15.2 is opus-15-2), and
// a name that is no code name at all is shown as it is stored.
// A board from before the shown fields sends none, and the page then makes the shown name
// itself (shownName, card-logic.ts, the same rule)

// a card's colour and place, the machine's state through the shelf mask (_shown)
type CardShownState = "new" | "queued" | "yours" | "working" | "note" | "done" | "parked";

// where a card sits, as the bin, the links and the search name it (_section_name)
type CardSection = "doing" | "docked" | "deferred" | "done";

// where a queued message stands with the agent (_pending_states)
type PendingState = "sent" | "delivered";

// who sent a message when it was not the reader (_sender): only "agent" today, and the
// agent's real name beside the name the person sees for it (_sender_out)
interface MessageSender {
  by?: "agent";
  agent?: string;
  agentShown?: string;
}

// how a message came, where its bubble shows it (_dictated): only "dictation" today, for
// one the reader sent with words speech to text put in the box still in it
interface MessageVia {
  via?: "dictation";
  // where the dictation begins among its words, when the board kept it (_dictated)
  viaFrom?: number;
}

// the cards a message or a reply names by [[title]]: each title to the card's id, as the
// board found them when the words were written, or to "" for a title no card has yet and so
// is read against the cards as they are now (CardRefs); absent where it named none
interface MessageRefs {
  refs?: CardRefs;
}

// one message a completed reply was given (_answered_out)
interface AnsweredMessage extends MessageSender, MessageVia, MessageRefs {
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

// the open question a card asks the person about work on another card: that card's
// id and when it was asked (_asks_reading)
interface CardAsks {
  to: string;
  ts: number;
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
  // how many messages the reader has sent on the card (_post_send): the grey line in its empty
  // typing box is worked out from it (composeLine); absent from a reading an older board made
  sends?: number;
  ball: string;
  docked: boolean;
  parked: boolean;
  dockedTs: number;
  parkedTs: number;
  doneTs: number;
  ts: number;
  context: string;
  project: string;
  pending: number;
  pendingTexts: string[];
  pendingStamps: number[];
  // the operation id each queued message was sent under, null for one sent without
  pendingOps: (string | null)[];
  pendingBy: ("agent" | null)[];
  // "dictation" for each queued message sent with dictated words in it, "allow" or "another" for a tap on a
  // button of the Stopped box, null for any other
  pendingVia?: ("dictation" | "allow" | "another" | null)[];
  // where each dictated one's dictation begins among its words, null for any other (_pending_via_from)
  pendingViaFrom?: (number | null)[];
  pendingStates: PendingState[];
  notedTexts: string[];
  // the same messages as their bubbles draw them: the robot, the microphone and the cards each
  // names, only on a card that has any (_noted_reading)
  noted?: AnsweredMessage[];
  // one entry for each queued message, null for one that names no card (_card_refs_reading)
  pendingRefs?: (CardRefs | null)[];
  replyRefs?: CardRefs;
  // the open question the card asks about another card, only on a card that has one
  asks?: CardAsks;
  // when the lane's agent marked the card settled (its last reply leaves the person nothing to
  // do there), only on a card that is (_settled_reading)
  settled?: number;
  // where a reply that says a failure failed, and the raw error (_reply_report_reading)
  replyReport?: { step: string; error: string };
  // the steps auto mode blocked under the card's reply, with the board's header words, only on a card
  // that has some (_reply_steps_reading)
  replySteps?: ReplySteps;
  ws: unknown;
  task: unknown;
  worktree: string;
  agentTs: number;
  // the agent whose reply landed on the card: its real name, as it gave it, and the name
  // the person sees for it (the card's ticket); both empty for a card no agent has answered
  agent: string;
  agentShown?: string;
  replyKind: string;
  replyId: string;
  replyTs: number;
  answered: AnsweredMessage[] | null;
  seen: number;
  turnTs: number;
  // the sound the card asks for when its work is done, waiting, and the last one that
  // rang (_sound_reading): a page plays a sound when rang.at rises (alertRings)
  sound?: { level: AlertLevel; marked: boolean };
  rang?: { level: AlertLevel; at: number };
  writing: boolean;
  bg: boolean;
  state: CardShownState;
  // when the card turned green, in seconds, moved back by the time its current stretch of work
  // ran before, and 0 while it is not green (_green_since): the pages show the time since it, as
  // a clock from the moment the card turns green, so the clock is that stretch's time
  greenTs: number;
  // when the board held the card, in seconds, and 0 while it is not held: green only for workers a dropped
  // network stopped, so the pages count to this moment and the same total stands still (_green_held)
  greenStop?: number;
  // when a handoff paused the card, in seconds, and 0 while it is not paused: the card stays green, its clock stands
  // still (greenStop is set with it) and the pages draw the paused ticket (_green_paused)
  greenPaused?: number;
  testing: boolean;
  // when the reader pinned the card to the top of its list, 0 while it is not pinned (POST /pin)
  pinnedTs?: number;
  queuePos: number;
  magic?: CardMagic;
}

// what a folder asked to be a project is answered (POST /project, _post_project): the
// lane made for it, its name, its folder and the server it is on, or why it was refused
interface ProjectAnswer {
  ok?: boolean;
  id?: string;
  name?: string;
  dir?: string;
  machine?: string;
  error?: string;
}
// a project lane (_post_project): its id, name and folder, and the server it is on
interface BoardProject {
  id: string;
  name: string;
  dir: string;
  server?: string | null;
  git?: unknown;
  // the onboarding's sample project, kept on the board and never listed or opened
  // (_post_project, and the mark _migrate puts on an older board's)
  sample?: boolean;
}

// the one tab bar both pages draw: the lane order and the lanes that are closed
interface BoardTabs {
  order: string[];
  closed: string[];
}

// a lane's agent as the row tag reads it: the name it last stated, its real name, and the
// name the person sees for it (claude when it stated none)
interface LaneAgent {
  name: string;
  nameShown?: string;
  alive: boolean;
  offrecord?: boolean;
  // the lane is this Mac's operator's, which starts its agent on the next card: not offline when only off
  operator?: boolean;
}

// each server's link: whether it is up, whether its projects are faded, and, only
// when true, whether its operator is too old to start agents (_remote_reading)
interface RemoteServer {
  name: string;
  up: boolean;
  faded: boolean;
  outdated?: boolean;
}
// what a project's line says of its server (remoteFaded): faded, or to be paired again
interface RemoteFade {
  server: string;
  name: string;
  outdated?: boolean;
}
// a project of this Mac whose folder is in question, as each reading carries it (folderTrouble, the
// folder watch in server.py): gone, replaced (another folder is at its path) or unsure (one folder
// may be the renamed one, named by now, or more than one could be), the path it had and the one
// folder it may have been renamed to, each written from ~ when it is inside the home folder
interface FolderTrouble {
  kind: "gone" | "replaced" | "unsure";
  was: string;
  now?: string;
}
// the line on such a project (folderTroubleLine): its words, and whether it offers Use it
interface FolderTroubleLine {
  kind: string;
  text: string;
  use: boolean;
}
// how a page takes part in the line's buttons (showFolderTrouble): its last reading, its way to say
// a refusal, to read the board again, where its folder picker stands, and where the line stands
interface FolderTroubleHost {
  state(): HostState | null;
  say(words: string): void;
  poll(): Promise<unknown>;
  picker(): FolderPickerOptions;
  // where the line stands: the Mac's card (main), under its bar; none, the body
  place?(): HTMLElement | null;
}
interface RemoteReading {
  servers: Record<string, RemoteServer>;
}

// the update on every reading while there is one (_update_reading)
interface UpdateReading {
  running?: boolean;
  offer?: string;
  version?: string;
  // the downloaded app's board: nothing offered, the version the app downloaded, or
  // could not
  app?: boolean;
  ready?: string;
  failed?: string;
  // with the ready line: nothing of any agent runs now (server.py, _agents_quiet)
  quiet?: boolean;
}

// one copy a run of the downloads the agents wait on brings (operator_link.setup_of)
interface SetupItem {
  agent: string;
  state: "waiting" | "downloading" | "ready" | "failed";
}
// the downloads the agents wait on, on every reading while this Mac's operator says
// there are some (_setup_reading): the operator's own mark and the run, how it stands, the copy downloading now,
// every copy it brings, the bytes brought and to bring (total null when that cannot
// be told), and for a failed run the first copy that failed and why; again while the
// person's ask to try again waits for the operator
interface SetupReading {
  by?: string;
  run: number;
  state: "running" | "ready" | "failed";
  now: string | null;
  items: SetupItem[];
  done: number;
  total: number | null;
  failed?: string;
  why?: "network" | "server" | "checksum" | "disk" | "other";
  again?: boolean;
}

// where the move of this Chrome-version board into the Mac app stands, on every reading while the job has
// a state and the folder may move (_app_move_reading): the run, the state, the step while it runs, the
// bytes of the download and the cause of a failure
interface AppMoveReading {
  run: number;
  state: "wanted" | "running" | "opened" | "moved" | "failed";
  stage: "downloading" | "checking" | "installing" | "opening" | null;
  done: number | null;
  total: number | null;
  why: string | null;
}

// one task of a workspace (_post_ws_task): its id, its words, and where it stands
interface WorkspaceTask {
  id: string;
  text: string;
  status: "pending" | "ongoing" | "done";
}
// one of a lane's workspaces, /state's workspaces[lane] (made in _migrate and
// _post_project): its id and name, when it started, its goal, its tasks and the task
// it is on (_post_ws_current)
interface Workspace {
  id: string;
  name: string;
  started: number;
  goal: string;
  tasks: WorkspaceTask[];
  current: string | null;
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
  trustedLanes?: string[];
  folderTrouble?: Record<string, FolderTrouble>;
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
  workspaces: Record<string, Workspace[]>;
  pages: Record<string, unknown>;
  listenerGap: Record<string, number>;
  agents: Record<string, LaneAgent>;
  // the card each lane's agent is writing words on now (_agent_typing_reading), or a list of
  // them when the board is holding the replies of more than one back to show the sign; a
  // board from before it sends none
  agentTyping?: Record<string, string | string[]>;
  // the agents that stopped unexpectedly whose pop-ups are still to show (_crash_reading)
  crashes?: CrashNotice[];
  // the html pages waiting to be drawn and checked before they are posted (_check_reading)
  checks?: MagicCheckAsk[];
  onboarding?: boolean;
  update?: UpdateReading;
  setup?: SetupReading;
  // the move of this Chrome-version board into the Mac app (_app_move_reading)
  appMove?: AppMoveReading;
  // speech to text in the reply box: the provider whose key the board keeps, on
  // every reading while one is kept, and absent otherwise
  speech?: SpeechFlag;
  // the run a lean reading came from (_desk_reading)
  epoch?: string;
  // the mark of the files the board's page is made of (_board_code_mark); a board from
  // before it sends none
  code?: string;
}
// the reading's speech to text flag (speech)
interface SpeechFlag {
  provider: string;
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
  // as on the board's card (_post_send)
  sends?: number;
  ball: string;
  docked: boolean;
  dockedTs: number;
  parked: boolean;
  ts: number;
  project: string;
  parkedTs: number;
  doneTs: number;
  pending: number;
  pendingTexts: string[];
  pendingStamps: number[];
  pendingOps: (string | null)[];
  pendingBy: ("agent" | null)[];
  // "dictation" for each queued message sent with dictated words in it, "allow" or "another" for a tap on a
  // button of the Stopped box, null for any other
  pendingVia?: ("dictation" | "allow" | "another" | null)[];
  // where each dictated one's dictation begins among its words, null for any other (_pending_via_from)
  pendingViaFrom?: (number | null)[];
  pendingStates: PendingState[];
  notedTexts: string[];
  // the same messages as their bubbles draw them: the robot, the microphone and the cards each
  // names, only on a card that has any (_noted_reading)
  noted?: AnsweredMessage[];
  pendingRefs?: (CardRefs | null)[];
  replyRefs?: CardRefs;
  // the open question the card asks about another card, only on a card that has one
  asks?: CardAsks;
  // when the lane's agent marked the card settled (its last reply leaves the person nothing to
  // do there), only on a card that is (_settled_reading)
  settled?: number;
  // where a reply that says a failure failed, and the raw error (_reply_report_reading)
  replyReport?: { step: string; error: string };
  // the steps auto mode blocked under the card's reply, with the board's header words, only on a card
  // that has some (_reply_steps_reading)
  replySteps?: ReplySteps;
  agentTs: number;
  // as on the board's card: the agent's real name and the name the person sees for it
  agent: string;
  agentShown?: string;
  seen: number;
  turnTs: number;
  // as on the board's card (_sound_reading)
  sound?: { level: AlertLevel; marked: boolean };
  rang?: { level: AlertLevel; at: number };
  replyKind: string;
  replyId: string;
  replyTs: number;
  answered: AnsweredMessage[] | null;
  writing: boolean;
  bg: boolean;
  state: CardShownState;
  // as on the board's card (_green_since)
  greenTs: number;
  // as on the board's card (_green_held)
  greenStop?: number;
  // as on the board's card (_green_paused)
  greenPaused?: number;
  magic?: CardMagic;
  testing: boolean;
  // as on the board's card (POST /pin)
  pinnedTs?: number;
  queuePos: number;
  // a card the page opened before the board has made it (standRecord, card-logic.js): on its way,
  // or not got through
  standIn?: "pending" | "failed";
}

// what the board answers an operation the phone sent (_post_send, _post_create), and
// keeps as its receipt (_op_commit): taken, a send's message number and card, a new
// card's id, and on the answer itself the board's revision, the card made as the phone
// reads it (_phone_box), and whether the answer is a receipt read again
interface OpResult {
  ok?: boolean;
  mid?: number;
  box?: string;
  id?: string;
  rev?: number;
  card?: PhoneBox | null;
  replayed?: boolean;
}

// whether an operation the phone sent landed (_op_status)
interface OpStatus {
  status: "unknown" | "applied";
  kind?: string;
  box?: string | null;
  result?: OpResult;
}

// the live section on every phone reading (_live_section)
interface PhoneLive {
  listening: Record<string, boolean>;
  listenerGap: Record<string, number>;
  agents: Record<string, LaneAgent>;
  remote: RemoteReading;
  agentTyping?: Record<string, string | string[]>;
  setup?: SetupReading | null;
  crashes?: CrashNotice[];
  checks?: MagicCheckAsk[];
}

// the phone's reading, /m/state (_phone_state); the cards, the order's changes and
// the board's fields come only when it changed. epoch, the board's run, and page,
// the mark of the phone page's own files, come on every reading from a board that
// knows them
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
  trustedLanes?: string[];
  folderTrouble?: Record<string, FolderTrouble>;
  epoch?: string;
  page?: string;
  delta?: number;
  count?: number;
  gone?: string[];
  after?: Record<string, string>;
  ids?: string[];
  // a mark of the board's order (server.py _order_mark), on a reading that brings only
  // the changed cards, for the page to check the order it rebuilt by
  orderMark?: string;
  ops?: Record<string, OpStatus>;
  boxes?: PhoneBox[];
  // speech to text, as the desk's reading carries it (BoardState's speech)
  speech?: SpeechFlag;
}

// what an agent holding a card is handed mid-work (_get_fresh). It is for the agent, not a
// page: a sender's name is the real one alone, since the agent names itself by it
interface FreshMessages {
  box?: string;
  messages: string[];
  message_via: (string | null)[];
  message_by: ("agent" | null)[];
  message_agent: (string | null)[];
}

// one row of a card's conversation (_get_thread)
interface ThreadMessage extends MessageSender, MessageVia, MessageRefs {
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
interface ReplyMeta extends MessageRefs, Partial<ReplySteps> {
  id: string | null;
  ts: number;
  answered: AnsweredMessage[] | null;
}
// one step auto mode blocked, as the board keeps it (_steps_checked): its name (the agent's
// description of it) or null, its whole command, the tool, auto mode's reason or null, and
// whether the work carried on without it or waits for the person's answer (the answer is
// the board's: allow, another, or words)
interface BlockStep {
  id: string;
  name: string | null;
  command: string;
  tool: string | null;
  reason: string | null;
  state: "carried" | "waiting";
  cut?: true;
  explain?: string | null;
  answer?: "allow" | "another" | "words";
}
// the steps under one reply (_reply_steps_reading, _row_steps_out): the header words, which are
// the board's; alone when the reply is those steps and nothing else
interface ReplySteps {
  head: string;
  alone: boolean;
  steps: BlockStep[];
}
// a card's older replies, oldest first, with each one's meta (_get_history)
interface HistoryAnswer {
  replies: string[];
  replyMeta: ReplyMeta[];
}

// a property an agent set on a card (_card_prop): the agent's real name and the name the
// person sees for it
interface CardProp {
  value: string;
  ts: number;
  agent: string;
  agentShown?: string;
}
// one card's properties (_get_props)
interface CardProps {
  id: string;
  title: string;
  project: string;
  section: CardSection;
  made: number | null;
  changed: number | null;
  branch: CardProp | null;
  status: CardProp | null;
}

// how a link follows from the card it points at (LINK_KINDS in server.py): the card goes on
// from it, was split from it, or was folded into it. A plain related link has none
type LinkKind = "continues" | "split" | "merge";
// a card at the other end of a link (_get_links)
interface LinkRow {
  id: string;
  title: string;
  project: string;
  section: CardSection;
  ts: number;
  // who made the link: the agent's real name and the name the person sees for it
  agent: string;
  agentShown?: string;
  kind?: LinkKind;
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
  links: { from: string; to: string; ts: number; agent: string; agentShown?: string; kind?: LinkKind }[];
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

// the person's profile (_profile_answer): its picture is the number of one of the board's
// drawings (PROFILE_PICTURES), or null before one is drawn
interface ProfileAnswer {
  name: string | null;
  email: string | null;
  emailYes: boolean | null;
  work: string | null;
  timeZone: string | null;
  picture: number | null;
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
// the windows of one tool that /limits has: fable, the weekly Fable limit, is only
// ever Claude's
interface LimitWindows {
  five_hour?: LimitWindow;
  weekly?: LimitWindow;
  fable?: LimitWindow;
}
// /limits (limits.py, answer): each tool that has a window to show, when codex was
// last read, the clock's own time and whether a renewal is running
interface LimitsAnswer {
  claude?: LimitWindows;
  codex?: LimitWindows;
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
  preview?: MagicPreview;
  widget?: string;
  // the width a page says it is laid out at, 360 to 2000 (its box mark), and what the page
  // kept of itself last time (the page store, _get_magic_body)
  width?: number;
  store?: MagicStore;
  // the cards its words or page name, by title, as the board found them (server.py, _refs_out): the
  // card's id, or "" for a title no card has yet; absent when it names none
  refs?: CardRefs;
}

// a widget's record, for the page showing it (_get_magic_widget): the card, the widget's
// name, the box's revision and the record's, what was said in it (an agent's message carries
// its agent's real name and, beside it, agentShown, the name the person sees) and its
// revision, and the widget's own memory and its revision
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

// a page waiting to be drawn and checked: its id, to be fetched with (GET /magic/check), and
// the card it is for
interface MagicCheckAsk {
  id: string;
  box: string;
}

// a website's preview, for a site that will not be framed (_magic_preview): its title, its
// description and the site's name, as plain text
interface MagicPreview {
  title: string;
  description: string;
  site: string;
}
