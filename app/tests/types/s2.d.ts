// types for the board's tests of batch s2, global, types only

// ---- the servers the cli tests bind for a free port --------------------------------

// node's http and tcp servers, named so the interfaces below can extend them
type CliTestsHttpServer = import("node:http").Server;
type CliTestsNetServer = import("node:net").Server;
// an http server a test's freePort binds to a loopback port before it reads the port
// back (cli-launch, cli-restart, client-error-reports): bound to a port, its address is
// the port's, never a pipe's name
interface CliTestsBoundHttpServer extends CliTestsHttpServer {
  address(): import("node:net").AddressInfo;
}
// the same for a tcp server (cli-stop's listenOn, cli-update's freePort)
interface CliTestsBoundNetServer extends CliTestsNetServer {
  address(): import("node:net").AddressInfo;
}

// ---- cli-quiet.test.cts ------------------------------------------------------------

// what one stood-in run of cmd_run is given (run): the run.config.json (an object
// written as JSON), what the port answers (a key of the test's states), what open
// prints when it fails ("ok" when it opens), whether the board is still starting, what
// the board says when asked to open its window ("ok", what open printed there, or null
// for a board from before it opened its own) and macOS's answer to controlling Chrome
interface CliQuietRunOptions {
  config?: object;
  board?: string;
  open?: string;
  booting?: boolean;
  opens?: string | null;
  allowed?: boolean;
}

// ---- client-error-reports.test.cts -------------------------------------------------

// the fixture server.py the test spawns (child), its standard input ignored and its
// output piped
type ClientErrorServerChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// one event of a page's incident history as the tests send it to /clientlog
// (incident): what happened and when, whether the page was visible and online, and
// how often it resumed; the rest are the event's own fields, which the tests vary
interface ClientErrorIncidentEvent {
  event: string;
  at: number;
  visible: boolean;
  online: boolean;
  resume: number;
  [field: string]: any;
}
// an incident report as the tests send it to /clientlog (incident): its kind and
// version, why it was marked and when, the card, what was lost or suppressed, and its
// events; later versions add build, worker and session, and the tests set any field
// on it to see the whole batch refused
interface ClientErrorIncident {
  kind: string;
  v: number;
  reason: string;
  marked: number;
  box: string;
  lost: number;
  suppressed: number;
  events: ClientErrorIncidentEvent[];
  [field: string]: any;
}
// one change that makes an incident invalid (the mutations and changes lists): it
// sets, deletes or retypes any field, so it takes the report as a plain record
type ClientErrorMutation = (r: Record<string, any>) => void;

// ---- cli-stop.test.cts -------------------------------------------------------------

// how the model of a process table, a listing, a clock and Chrome is set up for one
// stop (harness, stop; DEFAULTS gives each its default): the pids listening on each
// port offset, what the table says they are, the listing's answers, how the server
// behaves when signalled, what an answering board names as its folder, the offsets a
// bind cannot take, Chrome's windows as [id, tab urls] (null for unknown) and its close
// answers, the config, the lock's port offset and file, the phone link, the fake
// tailscale's Serve config, and whether every file the CLI opens is recorded
interface CliStopOptions {
  listen?: Record<number, number[]>;
  command?: string;
  listing?: string;
  listingUnknownAfter?: number | null;
  unreadableOffset?: number | null;
  unreadableAfterDeathOffset?: number | null;
  ignoresTerm?: boolean;
  ignoresKill?: boolean;
  termDenied?: boolean;
  killDenied?: boolean;
  livesOn?: boolean;
  reusedAfterTerm?: boolean;
  reusedOffPort?: boolean;
  unreadableAfterTerm?: boolean;
  portStaysHeld?: boolean;
  phoneTaken?: boolean;
  driftAt?: number | null;
  statePwd?: string;
  bindBlocked?: number[];
  chrome?: [number, string[]][] | null;
  closeAnswers?: Record<string, string | null>;
  config?: Record<string, unknown> | null;
  lockOffset?: number | null;
  lockFile?: string;
  bridge?: string;
  serve?: Record<string, unknown>;
  trap?: boolean;
}
// what the harness's say() printed (readEvents): the lines printed before it, every
// call the model saw as [kind, ...its arguments], each file the CLI touched as [how,
// path, mode], and the values a test asked say() for besides
interface CliStopEvents {
  said: string[];
  events: any[][];
  touched: string[][];
  [extra: string]: any;
}
// one stop through the model (stop): whether the command exited 0, its exit code when
// it did not, what it wrote, and what say() printed
interface CliStopRun extends CliStopEvents {
  ok: boolean;
  code?: number;
  stdout: string;
  stderr: string;
}
// what the two Chrome functions answered (chromeCases): each case's answer and the
// osascript runs it made as [argv, timeout], and the close script itself
interface CliStopChromeCases {
  results: { got: any; runs: [string[], number | null][] }[];
  script: string;
}
// a throwaway board of the real-stop tests (buildLive): its folder, its code folder,
// its port and its server.py
interface CliStopLive {
  root: string;
  board: string;
  port: number;
  server: string;
}

// ---- cli-restart.test.cts ----------------------------------------------------------

// how the model of a process table, a listing and a clock is set up for one restart
// (harness): the pids listening at the start, what the table says they are, the
// listing's answers, how the server behaves when signalled, what poll() says of the
// launched child (null while it runs), whether the port answers after the launch and
// with what shape, which pid ends up on the port (null for none) and whether it reads
// back as this folder's, the urls Chrome shows (null for unknown), whether open_app is
// stood in for ("STUB") or real, what open prints when it fails, what the board says
// Chrome answered to a tab sent on and to opening its window (null for no answer),
// macOS's answer to scripting Chrome, whether the board keeps a window's cookie, and
// whether the board started the update
interface CliRestartOptions {
  listeners?: number[];
  command?: string;
  listing?: string;
  listingUnknownAfter?: number | null;
  ignoresTerm?: boolean;
  livesOnAfterTerm?: boolean;
  reusedAfterTerm?: boolean;
  reusedOffPort?: boolean;
  unreadableAfterTerm?: boolean;
  portStaysHeld?: boolean;
  childExit?: number | null;
  answers?: boolean;
  stateShape?: string;
  newListener?: number | null;
  newListenerOurs?: boolean;
  chrome?: string[] | null;
  openApp?: string;
  openFails?: string | null;
  send?: string | null;
  boardOpens?: string | null;
  allowed?: boolean;
  keyKept?: boolean;
  fromBoard?: boolean;
}
// what the harness's say() printed (readEvents): the lines printed before it, every
// call the model saw as [kind, ...its arguments], and the values a test asked say()
// for besides
interface CliRestartEvents {
  said: string[];
  events: any[][];
  [extra: string]: any;
}
// one restart through the model (restart): whether the command exited 0, its exit
// code when it did not, what it wrote, and what say() printed
interface CliRestartRun extends CliRestartEvents {
  ok: boolean;
  code?: number;
  stdout: string;
  stderr: string;
}
// the window from before the lock at one moment (oldWindowThrough's before and after):
// what opening the board showed (its status, or "loop" for a redirect loop, the address
// it ended on, whether it is the board and whether the lock's page), the board page's
// own read of /state, and whether the window holds a cookie
interface CliRestartWindowView {
  page: { status: number | string; url: string; board: boolean; locked: boolean };
  read: number;
  cookie: boolean;
}
// one path through the window from before the lock (oldWindowThrough): the window
// before and after, every step the window model saw as [kind, ...], the pid now on
// the port, whether the board kept a window's cookie, and the lines the path printed
interface CliRestartOldWindowResult {
  before: CliRestartWindowView;
  after: CliRestartWindowView;
  seen: any[][];
  pid: number | null;
  keys: boolean;
  said: string[];
}

// ---- cli-update.test.cts -----------------------------------------------------------

// what a command run to its end gave (run): its exit code (1 for a failure that
// carried none) and what it wrote
interface CliUpdateResult {
  code: number;
  stdout: string;
  stderr: string;
}
// a throwaway signing key made in a world's own folder (makeKey): its name, its file
// and its line for a signers file
interface CliUpdateKey {
  name: string;
  file: string;
  line: string;
}
// a world of throwaway repositories (makeWorld): its folder, the bare origin, the
// checkout under test, the maintainer's clone, the fake uv's folder, the step marker,
// the flag a flaky step waits for, uv's log, the keys' folder and the environment every
// command runs with; the keys made by name and the maintainer's (none when the world
// lists no maintainer); git, and git that must succeed; the board's port, the launcher
// and the command in app/; and the maintainer's push (signed by the maintainer's key,
// another key, or null for unsigned), the checkout's head, an update run from outside
// the checkout, and what uv, the steps and the update record have seen
interface CliUpdateWorld {
  base: string;
  origin: string;
  user: string;
  dev: string;
  bin: string;
  marker: string;
  flag: string;
  uvLog: string;
  keys: string;
  env: NodeJS.ProcessEnv;
  keyed: Record<string, CliUpdateKey>;
  key: CliUpdateKey | undefined;
  git(cwd: string, ...args: string[]): Promise<CliUpdateResult>;
  mustGit(cwd: string, ...args: string[]): Promise<string>;
  port: number;
  cli: string;
  appCli: string;
  appLog: string;
  appCalls(): Promise<string[]>;
  push(files: Record<string, string>, message?: string, options?: { key?: CliUpdateKey | null }): Promise<string>;
  head(): Promise<string>;
  update(extraEnv?: Record<string, string>, ...args: string[]): Promise<CliUpdateResult>;
  uvCalls(): Promise<string[]>;
  markers(): Promise<string[]>;
  record(): Promise<any>;
}
