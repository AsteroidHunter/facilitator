// types for the board's tests of batch s3, global, types only

// ---- the tests that run their own copy of server.py ---------------------------------

// node's http and tcp servers, named so the interfaces below can extend them
type ServerCopyHttpServer = import("node:http").Server;
type ServerCopyNetServer = import("node:net").Server;
// an http server a test's freePort binds to a loopback port before it reads the port
// back (logging-*, history-count-migration, done-card-close, first-run-board): bound
// to a port, its address is the port's, never a pipe's name
interface ServerCopyBoundHttpServer extends ServerCopyHttpServer {
  address(): import("node:net").AddressInfo;
}
// the same for a tcp server (data-move's port pair, idle-stop's freePort)
interface ServerCopyBoundNetServer extends ServerCopyNetServer {
  address(): import("node:net").AddressInfo;
}
// a copy of server.py a test starts with its stdout and stderr piped to it (spawn with
// stdio ["ignore", "pipe", "pipe"]: logging-*, docked-server, delivery-states and the
// other tests that run the server themselves)
type ServerCopyChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// ---- logging-*.test.cts -------------------------------------------------------------

// a logging test's fixture folder (logging-crash and logging-lifecycle fixture): the
// temporary folder, the server's copy in it, and the log folder the server writes to
interface LoggingTestsPlace {
  dir: string;
  app: string;
  logs: string;
}
// a fixture server started by launch (logging-crash, logging-lifecycle): the process
// and what it has printed so far
interface LoggingTestsRun {
  child: ServerCopyChild;
  output: string;
}
// a board logging-core.test.cts's startBoard started: the process, its address, and
// what it has printed so far
interface LoggingCoreBoard {
  child: ServerCopyChild;
  origin: string;
  out: () => string;
}

// ---- the board's answers, as the tests that run their own server read them ---------

// one answer of the test's copy of the board (api in first-run-board,
// history-count-migration, docked-server and delivery-states): its status and its body
// parsed from JSON, typed by the route the caller asked (any when the caller only
// reads a field or two)
interface ServerCopyAnswer<T> {
  status: number;
  body: T;
}

// ---- first-run-board.test.cts -------------------------------------------------------

// what startServer is asked for: the run.config.json (its lanes each get the server's
// folder), the seed.json, and a state.json an older board saved
interface FirstRunBoardServerOptions {
  config?: { lanes?: { owner: string }[] };
  seed?: FixtureBoardSeed;
  state?: Record<string, unknown>;
}

// ---- history-count-migration.test.cts -----------------------------------------------

// a card as state.json keeps it, with the fields the test reads, copies or deletes
// (readState): the two count fields are optional because the test deletes them to
// stand in for a board from before the count
interface HistoryCountSavedBox {
  id: string;
  title: string;
  reply: string;
  reply_full: string;
  reply_short: string;
  pending: unknown[];
  replies: number;
  full_replies?: number;
  reply_kind?: string;
}
// state.json (readState): its cards and the version of the count it was saved with
interface HistoryCountSavedState {
  boxes: HistoryCountSavedBox[];
  history_counts_version?: number;
}

// ---- the tests that call a started board through node's http.request ----------------

// what a raw request to the board answered (call in framing, folder-picker-gate and
// magic-widget-routes, phone's call in curse-words): its status, its headers as node
// read them, and its body as text
interface BoardRequestAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// the same answer with its headers as sent, name and value in turn (framing's call:
// headerCount counts a header's copies there)
interface FramingAnswer extends BoardRequestAnswer {
  raw: string[];
}

// ---- the magic box's widget, as curse-words and magic-widget-routes read it ---------

// one message typed in a card's widget as its agent is handed it in /wait and /fresh
// (server.py _widget_entry)
interface WidgetTestsHanded {
  from: "widget";
  widget: string;
  about: string;
  text: string;
  ts: number;
}
// a claim /wait hands an agent (server.py _wait_poll): the card, its title and
// queued messages, the receipt to come back with, and the widget's messages, only on
// a claim that has any
interface WidgetTestsClaim {
  box: string;
  title: string;
  messages: string[];
  ack: string;
  widget_messages?: WidgetTestsHanded[];
}
// /fresh's answer with the widget's messages beside the card's, only when there are any
interface WidgetTestsFresh extends FreshMessages {
  widget_messages?: WidgetTestsHanded[];
}
// one entry of a widget's record (server.py _post_magic_send, _post_magic_answer): its
// number, who said it ("you" or "agent"), the item it is about, its words and time,
// and the answering agent's name
interface WidgetTestsMessage {
  id: number;
  by: string;
  about: string;
  text: string;
  ts: number;
  agent?: string;
}
// /magic/widget's answer (server.py _get_magic_widget) with its thread's entries read
interface WidgetTestsRecord extends Omit<MagicWidgetRecord, "thread"> {
  thread: WidgetTestsMessage[];
}

// ---- curse-words.test.cts -----------------------------------------------------------

// the started board curse-words talks to, with the phone's session cookie it keeps on
// it once the phone has signed in (phone)
interface CurseWordsRoutesBoard extends BoardFixture {
  phoneCookie?: string;
}
// a card as state.json keeps it, with the fields curse-words reads (stored): its queued
// messages, each with its words and who sent it
interface CurseWordsRoutesSavedBox {
  id: string;
  pending: { text: string; by?: string }[];
}
// state.json (stored): its cards
interface CurseWordsRoutesSaved {
  boxes: CurseWordsRoutesSavedBox[];
}
// /search's answer (card_search.py), with the field of each result curse-words reads
interface CurseWordsRoutesSearch {
  results: { card: string }[];
}

// ---- idle-stop.test.cts -------------------------------------------------------------

// a sandbox board of idle-stop's board(): the sandbox, and the file its fake osascript
// writes each call to, which board() adds once the sandbox is made
interface IdleStopPlace extends BoardSandbox {
  osascript?: string;
}

// ---- desk-lean-reads.test.cts -------------------------------------------------------

// a card of the board desk-lean-reads reads: the board's card, and the probe file's
// words the fixture's patch adds to card m1 while that file exists
interface DeskLeanReadsBox extends BoardBox {
  probe?: string;
}
// a reading of that board, as /state gives it or the page's reading code hands it on:
// its cards as above, the probe file's words the patch adds while the file exists, and
// the time the page's draw writes into the reading it is handed (index.html's fetchedAt)
interface DeskLeanReadsReading extends Omit<BoardState, "boxes"> {
  boxes: DeskLeanReadsBox[];
  probe?: string;
  fetchedAt?: number;
}
// what the page's fetch notes of each answer the board gave it (page's answers): the
// address asked, the answer's size, whether it was lean, the cards it carried, the
// fields it set, and a lean answer's field order, cards gone and new cards' places
// (each only on an answer that has them), and whether it carried the cards' ids
interface DeskLeanReadsAnswer {
  url: string;
  bytes: number;
  lean: boolean;
  cards: string[];
  set: string[];
  keys?: string[];
  gone?: string[];
  after?: Record<string, string>;
  ids: boolean;
}
// the fetch a test hands the page's reading code in its vm (fetchBoard): the address
// asked, answered with the board's own answer read as JSON
type DeskLeanReadsFetch = (url: string) => Promise<{ json(): Promise<any> }>;

// ---- data-move.test.cts -------------------------------------------------------------

// how a command data-move ran ended (run): its exit code, and what it printed and
// wrote to stderr
interface DataMoveRun {
  code: number;
  stdout: string;
  stderr: string;
}
// a test's throwaway world (makeWorld): the bare origin, the developer's clone that
// pushes, the folder the user's checkout is in, that checkout and the folder beside
// it, the stand-ins' folder, the home folder, the log the stand-in open writes, the
// environment every command runs with, git run in a folder, the push of the new
// layout, the board's port, the checkout's command and data folder, and its update
interface DataMoveWorld {
  base: string;
  origin: string;
  dev: string;
  parent: string;
  user: string;
  beside: string;
  bin: string;
  home: string;
  opened: string;
  env: NodeJS.ProcessEnv;
  git: (cwd: string, ...args: string[]) => string;
  pushNew: () => void;
  port: number;
  cli: string;
  data: string;
  update: (extra?: Record<string, string>) => Promise<DataMoveRun>;
}
// one file a move copied, as data/.moved records it (data_folder.py move): where it
// was, its place in data/ and in the backup, its size, its SHA-256, and whether it
// was a link
interface DataMoveItem {
  from: string;
  to: string;
  backup: string;
  size: number;
  sha256: string;
  linked: boolean;
}
// data/.moved, the record of a move (data_folder.py move and finish): the backup's
// name, every file copied, when the finish ran (null until it has), and each old
// copy the finish kept, with why
interface DataMoveRecord {
  backup: string;
  items: DataMoveItem[];
  finished: string | null;
  kept: { path: string; why: string }[];
}
