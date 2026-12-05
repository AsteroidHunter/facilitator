// the window's gate on the board's own address. while the board is down, a program of
// another account on this Mac can take its port, and whatever the window sent there (its
// pass in a cookie, its requests, a page it loads) would go to that program. so the window
// sends nothing to the board's address from the board guard's first word that the board is
// going or gone until the app has handled the next `ready`. that ready closes the window's
// old connections, clears the address's service workers, gets a new pass, and only then
// opens the gate (cleanReady). the guard says `stopping` before every stop it makes itself
// and waits a moment for the app's word that the gate is shut (guard.say("gated")); a board
// that ends some other way (a crash) shuts the gate at the guard's `lost`
//
// each word about the board bumps a generation, and a ready's work opens the gate only when
// no word came since it began, so a board that stopped again while the work ran stays shut

// the guard's words that say nothing about the board's state: its own pass and hello, and
// the two asks that the app quit (the board keeps running; a quit the person cancels leaves
// the window as it was)
const NOT_ABOUT_THE_BOARD = ["pass", "hello", "quit-asked", "replace-asked"];

// the host names that reach the board's port: its own address and the loopback names for it
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]", "0.0.0.0"];
const SCHEMES = ["http:", "https:", "ws:", "wss:"];

class BoardGate {
  declare generation: number;
  declare closed: boolean;

  constructor() {
    this.generation = 0;
    // shut from the start: nothing is sent to the board before its first ready
    this.closed = true;
  }

  // the guard's event: any word about the board bumps the generation and shuts the gate
  onGuardEvent(event: GuardEvent) {
    if (NOT_ABOUT_THE_BOARD.includes(event.event)) return;
    this.generation += 1;
    this.closed = true;
  }

  // the generation at the start of a ready's work, for open
  begin(): number {
    return this.generation;
  }

  // opens the gate when no word about the board came since begin gave the token; false
  // (still shut) when one did, which has its own ready to wait for
  open(token: number): boolean {
    if (token !== this.generation) return false;
    this.closed = false;
    return true;
  }

  isClosed(): boolean {
    return this.closed;
  }

  // whether a request may go: anything but one to the board's own host and port while the
  // gate is shut. any of http, https, ws and wss counts, and so does a loopback name for
  // the same port, since each reaches whatever holds it
  allows(url: string, origin: string | null): boolean {
    if (!this.closed || !origin) return true;
    return !toBoardPort(url, origin);
  }
}

// whether this address is on the board's port at a loopback name, over a scheme that goes
// to a socket
function toBoardPort(url: string, origin: string): boolean {
  let asked: URL;
  let board: URL;
  try {
    asked = new URL(url);
    board = new URL(origin);
  } catch (e) {
    return false;
  }
  if (!SCHEMES.includes(asked.protocol)) return false;
  return asked.port === board.port && (asked.host === board.host || LOOPBACK_HOSTS.includes(asked.hostname));
}

// what a ready does before the window may talk to the board again: its old connections
// closed (an answer to a request made while another program held the port could still be
// on one), the address's service workers cleared (one that program set would go on
// controlling the address), a new pass, and then the gate. a step that fails does not stop
// the next: the board is loaded anyway, as a board without the lock opens and a locked one
// is dealt with by the app's 401 rule. false when a word about the board came meanwhile
async function cleanReady(gate: BoardGate, origin: string, from: string | null, steps: BoardGateSteps): Promise<boolean> {
  const token = gate.begin();
  try { await steps.closeConnections(); } catch (e) { /* the board is loaded anyway */ }
  try { await steps.clearWorkers(origin); } catch (e) { /* the board is loaded anyway */ }
  try { await steps.enterPass(origin, from); } catch (e) { /* the board is loaded anyway */ }
  return gate.open(token);
}

module.exports = { BoardGate, cleanReady, toBoardPort, NOT_ABOUT_THE_BOARD } satisfies Api;
export type Api = { BoardGate: typeof BoardGate; cleanReady: typeof cleanReady; toBoardPort: typeof toBoardPort; NOT_ABOUT_THE_BOARD: typeof NOT_ABOUT_THE_BOARD };
