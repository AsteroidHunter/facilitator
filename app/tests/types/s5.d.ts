// types for the board's tests of batch s5, global, types only

// one older install in tests/fixtures/older-statusline-installs.json, as the
// statusline-install and statusline-move tests read it: the settings file
// before the install (null where there was none), after it, and the record
interface StatuslineOlderInstall {
  before: string | null;
  after: string;
  record: string;
}

// node's http server, named so the probe server below can extend it
type TestPortProbeHttpServer = import("node:http").Server;
// the server a test's freePort binds to a tcp port before it reads its address
// (startup-overlap, spotify-app-id and workspace-pages tests): bound to a port,
// its address is the port's, never a pipe's name
interface TestPortProbeServer extends TestPortProbeHttpServer {
  address(): import("node:net").AddressInfo;
}

// what the settings-store test's request is asked for: the method, the headers
// and the body
interface SettingsStoreRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
// the settings-store test's answer, read whole before it is handed back
// (request): its status, and its body as text or as parsed json
interface SettingsStoreAnswer {
  status: number | undefined;
  text(): Promise<string>;
  json(): Promise<any>;
}

// one of a project's view pages, as /state's pages[lane] carries it
// (server.py _page_record; workspace-pages test): its id, "board" or "blank",
// and when it was made
interface WorkspacePagesServerPage {
  id: string;
  kind: string;
  created: number;
}
// the board as /state answers it, its pages read as the list each lane has
// (workspace-pages test)
interface WorkspacePagesState extends BoardState {
  pages: Record<string, WorkspacePagesServerPage[]>;
}
// what adding a page answers (POST /pages/new; workspace-pages test): taken,
// the new page's id, the lane's pages after it and the board's revision
interface WorkspacePagesAdded {
  ok: boolean;
  id: string;
  pages: WorkspacePagesServerPage[];
  rev: number;
}

// a board of the tokens-route test's own (board): its folder, its home folder,
// its address, the running server (null before start), its token cache file,
// and the calls the test makes on it; days answers /tokens/daily
interface TokensRouteBoard {
  dir: string;
  home: string;
  origin: string;
  child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null;
  cache: string;
  start(extra?: Record<string, string>): Promise<TokensRouteBoard>;
  stop(): Promise<void>;
  get(route: string): Promise<{ status: number; body: any }>;
  days(n: number): Promise<TokensDaily>;
  total(n?: number): Promise<number>;
}
// one log file's row in the token counts' cache file, data/tokens-cache.json
// (tokens.py; tokens-route test): how far it was read, and whether the board
// wrote it (null where a cache from before did not say)
interface TokensRouteCacheRow {
  offset: number;
  board?: boolean | null;
}
// the token counts' cache file (tokens-route test): its version and a row per
// log file
interface TokensRouteCache {
  version: number;
  files: Record<string, TokensRouteCacheRow>;
}

// one raw request's answer in the upload-route test (send): its status and
// headers, and its body parsed as json (null where it was not json); or, for a
// request the test cut, status 0 and the socket's error
interface UploadRouteAnswer {
  status: number | undefined;
  json?: any;
  headers?: import("node:http").IncomingHttpHeaders;
  error?: Error;
}

// the phone's whole reading, /m/state asked with no since or an empty one
// (server-testing and tab-order-stamps tests): a whole reading always carries
// the cards
interface PhoneWholeReading extends PhoneState {
  boxes: PhoneBox[];
}

// the board as server.py saves it in data/state.json (tab-order-stamps test):
// its cards, each a saved record read back as json, and the rest of the file
interface TabOrderStampsSavedBoard {
  boxes: any[];
  [field: string]: unknown;
}

// one request's answer in the spotify-session test, read whole before it is
// handed back (request): its status, its headers and its body as text
interface SpotifySessionAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}

// one request's answer in the site-guard test, read whole before it is handed
// back (call): its status, its headers and its body as text
interface SiteGuardAnswer {
  status: number | undefined;
  headers: import("node:http").IncomingHttpHeaders;
  text: string;
}
