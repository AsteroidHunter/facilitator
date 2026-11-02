// types for the board's tests of batch s1, global, types only

// what app-python.test's python driver prints after RESULT (drive): the call's
// output, its exit code or message, its value, uv's calls and the events the
// stubs saw, the new pyvenv.cfg, whether the old .venv's marker is still there,
// and whether the cli stopped the board
interface AppPythonResult {
  out: string;
  exit: string | number | null;
  value: unknown;
  calls: string[][];
  events: string[];
  cfg: string | null;
  old: boolean;
  stopped_flag: boolean;
}

// a card as the board's state.json keeps it, as agent-routes-pages.test reads it
// (card): its id, its state and the messages waiting on it
interface AgentRoutesSavedCard {
  id: string;
  state: string;
  pending: { mid: number; text: string; ts: number }[];
}

// what chrome-acceleration.test's withChrome hands each case: the install sandbox,
// the fake Chrome folder and its Local State file, that file's first text, a reader
// of the file as it is now, and where the installer's backup of it would go
interface ChromeAccelerationRun {
  f: Awaited<ReturnType<import("../installer-sandbox.cts").Api["sandbox"]>>;
  folder: string;
  file: string;
  original: string;
  read: () => Promise<string>;
  backup: string;
}

// a card as the board's state.json keeps it, as bin-server.test reads it (saved):
// its id, when it last changed, and the rest of its record, compared whole
interface BinServerSavedCard {
  id: string;
  changed: number;
  [field: string]: unknown;
}
// the board's state.json as bin-server.test reads it (saved): its cards, the queue,
// and the Bin with each card and when it went in
interface BinServerSaved {
  boxes: BinServerSavedCard[];
  inbox: string[];
  bin: { card: BinServerSavedCard; ts: number }[];
}
// a row of the Bin's list as GET /bin answers it (server.py _get_bin), as
// bin-server.test reads it: the card, the section it left, when it went in and
// when it is deleted for good
interface BinServerRow {
  id: string;
  title: string;
  owner: string;
  section: string;
  ts: number;
  until: number;
}

// node's http server, named so an interface can extend it (PortProbeHttpServer)
type PortProbeHttpServerBase = import("node:http").Server;
// an http server a test binds to a tcp port and reads that port back from
// (claim-rollback, board-tabs-and-read-state, bridge and bridge-transport tests):
// bound to a port, its address is the port's, never a pipe's name
interface PortProbeHttpServer extends PortProbeHttpServerBase {
  address(): import("node:net").AddressInfo;
}
// node's tcp server, named so an interface can extend it (PortProbeNetServer)
type PortProbeNetServerBase = import("node:net").Server;
// a tcp server cli-app.test binds to a port (listenOn) and, bound to port 0, reads the
// port it was handed back from: bound to a port, its address is the port's
interface PortProbeNetServer extends PortProbeNetServerBase {
  address(): import("node:net").AddressInfo;
}

// the board's /state answer as claim-rollback.test reads it (stateUntil): each
// lane's listening flag and held card, and each card's id, colour state and place
// in its lane's queue (server.py _ui_state)
interface ClaimRollbackState {
  listening: Record<string, boolean>;
  busy: Record<string, string | null>;
  boxes: { id: string; state: string; queuePos: number }[];
}

// the tab bar's record as the board keeps and answers it (board-tabs-and-read-state
// test): the lanes in the bar's order and the lanes that are closed
interface BoardTabsRecord {
  order: string[];
  closed: string[];
}
// the board's /state answer as board-tabs-and-read-state.test reads it (state): the
// tab record, each card's id and read count, and the board's title
interface BoardTabsState {
  tabs: BoardTabsRecord;
  boxes: { id: string; seen: number }[];
  title: string;
}

// one cli run in a sandbox as cli-bridge-follows-run-stop.test reads it (cli): its
// exit code and stderr, the lines it printed, the pages it would have opened, and
// each Serve change it made with whether the board answered at that moment
interface CliBridgeFollowsRun {
  code: number;
  stderr: string;
  said: string[];
  windows: string[];
  seen: [action: string, answered: boolean][];
}

// what cli-install.test's python driver prints after RESULT (run, with snapshot):
// the command's output, its SystemExit message or null, which of install's files
// exist, every subprocess call, where npm ci ran, and what the uv installer script
// was handed (UV_NO_MODIFY_PATH alone, and the whole record of its run)
interface CliInstallResult {
  out: string;
  exit: string | null;
  files: Record<string, boolean>;
  calls: string[][];
  npm_cwd: string | null;
  sh_no_modify: string | null;
  sh: CliInstallScriptRun;
}
// the fake sh's record of the uv installer's run (cli-install.test, the SH stub): the
// env's UV_NO_MODIFY_PATH, whether its output was captured, the script it was handed,
// and the sha256sum stand-in on its PATH with what that stand-in printed, when there
// was one
interface CliInstallScriptRun {
  no_modify: string | null;
  capture?: boolean;
  input?: string;
  shim?: string;
  shim_says?: string;
}

// a target as Chrome's Target.getTargets lists it, as board-line-browser.test reads
// it: its id, its kind (page, shared_worker) and its address
interface BoardLineTargetInfo {
  targetId: string;
  type: string;
  url: string;
}
// one background tab board-line-browser.test made (Browser.tab): its target, the
// requests it has sent and when, a function (or its source) run in the page on an
// argument with its value handed back, a wait for such a function to come true that
// answers when it did, and how many readings of /state it has made since a time
interface BoardLineTab {
  targetId: string;
  requests: { url: string; at: number }[];
  eval(fn: string | ((arg: any) => unknown), arg?: unknown): Promise<any>;
  until(fn: string | ((arg: any) => unknown), what: string, ms?: number, arg?: unknown): Promise<number>;
  reads: (since: number) => number;
}

// node's child process with pipes for its stdout and stderr, named so an interface
// can extend it (BridgeTransportServer)
type BridgeTransportServerBase = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
// the fixture server bridge-transport.test starts (startServer), with a reader of
// what it has printed so far, which startServer sets once the pipes are read
interface BridgeTransportServer extends BridgeTransportServerBase {
  output?: () => string;
}
// one answer of bridge-transport.test's core http request (httpReq): its status, its
// body parsed from json (null when it was not json), its headers, its Retry-After,
// and how long it took
interface BridgeTransportAnswer<T = any> {
  status?: number;
  body: T;
  headers: import("node:http").IncomingHttpHeaders;
  retryAfter?: string;
  ms: number;
}
// the board's /state answer as bridge-transport.test reads it: each card's id, the
// messages waiting on it and its last full reply, and each lane's listening flag
interface BridgeTransportState {
  boxes: { id: string; pendingTexts: string[]; replyFull: string }[];
  listening: Record<string, boolean>;
}

// a Tailscale Serve config as bridge.test builds it for the fake tailscale's
// serve.json (servingBoard, unrelatedConfig): its listeners by port, its web
// handlers by host and port and then by path, Funnel by host and port, and named
// Services and foreground sessions, each a config of the same shape
interface BridgeServeConfig {
  TCP: Record<string, Record<string, unknown>>;
  Web: Record<string, { Handlers: Record<string, BridgeServeHandler> }>;
  AllowFunnel?: Record<string, boolean>;
  Services?: Record<string, BridgeServeConfig>;
  Foreground?: Record<string, BridgeServeConfig>;
}
// one web handler of a Serve config (bridge.test): where it proxies to, and any
// other field it carries
interface BridgeServeHandler {
  Proxy: string;
  [field: string]: unknown;
}

// one answer of bridge-gate-cookie.test's raw request (request): its status, its
// headers, the cookies it set, and its body as text
interface BridgeGateCookieAnswer {
  status?: number;
  headers: import("node:http").IncomingHttpHeaders;
  cookies: string[];
  text: string;
}
// the gate fixture bridge-gate-cookie.test starts (before): the copy's folder and
// its app, the board's port and the bridge's port above it, the server process, the
// bridge's origin and the copy's home folder, then the sign-in's answer, the session
// cookie's value and the Cookie header that carries it
interface BridgeGateCookieFixture {
  outer: string;
  app: string;
  port: number;
  bridge: number;
  child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
  origin: string;
  home: string;
  login: BridgeGateCookieAnswer;
  value: string;
  cookie: { Cookie: string };
}

// one answer of board-lock.test's raw request (raw): its status (an answer to a
// request always has one), its headers and its body as text
interface BoardLockAnswer {
  status: number;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
// the vm sandbox board-lock.test runs a page's reading code in (pageCode): the
// page's MessageChannel and problem report, a tab's session marks, its location's
// reload and replace, which are written down, and a fetch that asks this board
type BoardLockPageSandbox = {
  MessageChannel: typeof MessageChannel;
  reportProblem(): void;
  sessionStorage: {
    getItem: (key: string) => string | null | undefined;
    setItem: (key: string, value: unknown) => unknown;
    removeItem: (key: string) => unknown;
  };
  location: { reload: () => unknown; replace: (to: string) => unknown };
  fetch(route: string): Promise<{ status: number; ok: boolean; json: () => Promise<any> }>;
};

// node's require, as bridge-transport.test calls it inline for core http
// (require("node:http").request(..., response => ...), in httpReq): the module it
// hands back is node:http itself, so the request's callback takes its answer's type
declare namespace NodeJS {
  interface Require {
    (id: "node:http"): typeof import("node:http");
  }
}
