// the line the app opens to its board for speech to text (app/speech_line.py is the board's end of it). the
// board holds no speech key: for each dictation it asks the app, down this line, for a token that lives 60
// seconds, and the app answers with one POST for each request. the line is Server-Sent Events (GET
// /speech/line), opened once the guard has shown that the board on the address is this folder's own
// (ProvenBoard, as the app's other calls to the board wait for), carrying the window cookie the app already
// holds and naming the board's own origin, as the board's own window does. it never carries the agent key, which
// the board refuses it for. the app listens on no port. a line that closes, or a board that is not proven, is
// opened again at the next try and at each guard `ready`.
//
// the requests are {id, op, provider}, and a key too for an add or a move:
//   token    a token from the provider for the key held, answered {id, token}
//   add      a key a person typed in Settings, checked by making a 10-second token, held only when the provider
//            takes it (or says the account has no credit): answered {id, kind: ok | no-credit | refused |
//            unreachable | failed}
//   move     a key an earlier board's settings file held: kept, read back from the file, one token made with it,
//            and answered ok; the board deletes it from its files only on that answer
//   remove   the provider's key deleted from the store
// and, when the line opens and whenever it changes, the app reports which providers it holds a key for and whether
// each was refused (POST /speech/held), so the board can say so in settings.json with no key in it. a provider that
// refuses the key at a token call marks it refused. nothing here writes a key or a token to the log
const { mint, TOKEN_SECONDS, CHECK_SECONDS, PROVIDER_NAMES }: import("./pure/speech-mint").Api = require("./pure/speech-mint");

const RETRY_MS = 1500;          // the pause between tries to open the line
const ID_SHAPE = /^[0-9a-f]{16}$/;
const OPS = ["token", "add", "move", "remove"];
const KEY_SHAPE = /^[\x21-\x7e]{1,512}$/;     // visible ASCII, no spaces: what a header can carry
const ANSWER_MS = 15000;        // how long a post to the board is waited for

class SpeechLine {
  declare opts: SpeechLineOptions;
  declare fetchFn: typeof fetch;
  declare stopped: boolean;
  declare controller: AbortController | null;
  declare waker: (() => void) | null;
  declare open: boolean;
  declare lines: number;

  constructor(opts: SpeechLineOptions) {
    this.opts = opts;
    this.fetchFn = opts.fetch || fetch;
    this.stopped = false;
    this.controller = null;
    this.waker = null;
    this.open = false;
    this.lines = 0;
  }

  start(): void {
    this._run().catch(() => {});
  }

  stop(): void {
    this.stopped = true;
    this._abort();
    this.wake();
  }

  // try to open the line now rather than at the next pause
  wake(): void {
    const done = this.waker;
    this.waker = null;
    if (done) done();
  }

  // the guard's events, passed on from the app's: a `ready` is the time to open the line, and any word that takes
  // the board's proof away (it was lost, moved, stopped or is starting again) closes it, so nothing more is sent
  // down a line to a board that is no longer shown to be this folder's. the guard's own `pass` and `hello` say
  // nothing about the board
  onGuardEvent(event: GuardEvent): void {
    if (event.event === "ready") this.wake();
    else if (event.event !== "pass" && event.event !== "hello") this._abort();
  }

  _abort(): void {
    const controller = this.controller;
    if (controller) controller.abort();
  }

  async _run(): Promise<void> {
    while (!this.stopped) {
      const origin = this.opts.origin();
      if (origin && this.opts.proves(origin) && this.opts.keys.ready) {
        try {
          await this._line(origin);
        } catch (e) {
          // a line that did not open, or broke: the pause below, then another try
        }
      }
      if (this.stopped) return;
      await new Promise<void>(done => {
        const timer = setTimeout(() => { this.waker = null; done(); }, this.opts.retryMs ?? RETRY_MS);
        this.waker = () => { clearTimeout(timer); done(); };
      });
    }
  }

  async _headers(origin: string): Promise<Record<string, string>> {
    const cookie = await this.opts.cookie(origin);
    return { "Origin": origin, ...(cookie ? { "Cookie": cookie } : {}) };
  }

  // one line, from its opening to its end: the requests are answered as they come, each on its own
  async _line(origin: string): Promise<void> {
    const controller = new AbortController();
    this.controller = controller;
    try {
      const got = await this.fetchFn(origin + "/speech/line", {
        headers: { ...(await this._headers(origin)), "Accept": "text/event-stream" },
        redirect: "manual", signal: controller.signal,
      });
      if (got.status !== 200 || !got.body) {
        // a second line is refused 409, and the lock 401 while the window has no cookie yet: not logged
        // each time, the pause between tries is the answer
        if (got.status !== 409 && got.status !== 401) this.opts.log({ kind: "speech-line", event: "refused", status: got.status });
        try { await got.body?.cancel(); } catch (e) { /* closed */ }
        return;
      }
      this.open = true;
      this.lines += 1;
      this.opts.log({ kind: "speech-line", event: "opened" });
      this._report(origin).catch(() => {});
      const decoder = new TextDecoder();
      const reader = got.body.getReader();
      let text = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += decoder.decode(chunk.value, { stream: true });
        let end = text.indexOf("\n");
        while (end >= 0) {
          const line = text.slice(0, end).replace(/\r$/, "");
          text = text.slice(end + 1);
          if (line.startsWith("data:")) this._request(origin, line.slice(5).trim());
          end = text.indexOf("\n");
        }
        if (text.length > 65536) break;    // a line that never ends is not the board's
      }
    } finally {
      if (this.open) this.opts.log({ kind: "speech-line", event: "closed" });
      this.open = false;
      if (this.controller === controller) this.controller = null;
    }
  }

  _request(origin: string, text: string): void {
    let request: SpeechRequest | null = null;
    try {
      const said = JSON.parse(text);
      if (said && typeof said === "object" && typeof said.id === "string" && ID_SHAPE.test(said.id)
          && OPS.includes(said.op) && typeof said.provider === "string"
          && (said.key === undefined || (typeof said.key === "string" && KEY_SHAPE.test(said.key)))) request = said;
    } catch (e) {
      request = null;
    }
    if (!request) return;
    this._answer(origin, request).catch(() => {});
  }

  // what a request comes to and its answer posted: {id, token} for a token, and {id, kind} for the rest
  async _answer(origin: string, request: SpeechRequest): Promise<void> {
    const outcome = await this._do(origin, request);
    await this._post(origin, "/speech/answer", { id: request.id, ...outcome });
  }

  async _do(origin: string, request: SpeechRequest): Promise<{ token: string } | { kind: string }> {
    const { op, provider } = request;
    const keys = this.opts.keys;
    if (!PROVIDER_NAMES.includes(provider)) return { kind: "failed" };
    if (op === "remove") {
      const gone = await keys.forget(provider);
      this.opts.log({ kind: "speech-keys", event: "removed", provider, kept: !gone });
      return { kind: gone ? "ok" : "failed" };
    }
    if (op === "token") {
      const key = keys.key(provider);
      if (!key) return { kind: "failed" };
      const made = await mint(provider, key, TOKEN_SECONDS, this.opts.hosts, this.fetchFn);
      if (made.kind === "ok") return { token: made.token };
      if (made.kind === "refused" && await keys.mark(provider, true)) this._report(origin).catch(() => {});
      return { kind: made.kind };
    }
    const key = request.key;
    if (!key) return { kind: "failed" };
    if (op === "add") {
      const made = await mint(provider, key, CHECK_SECONDS, this.opts.hosts, this.fetchFn);
      if (made.kind !== "ok" && made.kind !== "no-credit") return { kind: made.kind };
      // a key the provider takes is held; one the store cannot keep is not
      if (!await keys.keep(provider, key)) return { kind: "failed" };
      this.opts.log({ kind: "speech-keys", event: "added", provider });
      return { kind: made.kind };
    }
    return await this._move(origin, provider, key);
  }

  // a key from an earlier board's settings file: kept, read back from the file, and one token made with it. the
  // answer is ok once the provider has answered (a key it refuses is held all the same, marked refused, since it
  // is the person's key and the file must not keep it); a provider that cannot be reached, or fails, leaves the
  // store as it was and the board's file as it was, for the next line's try
  async _move(origin: string, provider: string, key: string): Promise<{ kind: string }> {
    const keys = this.opts.keys;
    const before = keys.key(provider);
    const restore = async () => { if (before) await keys.keep(provider, before); else await keys.forget(provider); };
    if (!await keys.keep(provider, key)) return { kind: "failed" };
    if (await keys.readBack(provider) !== key) { await restore(); return { kind: "failed" }; }
    const made = await mint(provider, key, CHECK_SECONDS, this.opts.hosts, this.fetchFn);
    if (made.kind === "refused") await keys.mark(provider, true);
    else if (made.kind !== "ok" && made.kind !== "no-credit") { await restore(); return { kind: made.kind }; }
    this.opts.log({ kind: "speech-keys", event: "moved", provider, result: made.kind });
    this._report(origin).catch(() => {});
    return { kind: "ok" };
  }

  // tell the board which providers a key is held for, and whether each was refused
  async _report(origin: string): Promise<void> {
    await this._post(origin, "/speech/held", { keys: this.opts.keys.held() });
  }

  async _post(origin: string, route: string, body: unknown): Promise<number | null> {
    try {
      const got = await this.fetchFn(origin + route, {
        method: "POST", body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(ANSWER_MS),
        headers: { ...(await this._headers(origin)), "Content-Type": "application/json" },
      });
      try { await got.arrayBuffer(); } catch (e) { /* closed */ }
      return got.status;
    } catch (e) {
      return null;
    }
  }
}

module.exports = { SpeechLine, RETRY_MS } satisfies Api;
export type Api = { SpeechLine: typeof SpeechLine; RETRY_MS: number };
