// the first-open screen's sign-in, one agent at a time, apart from electron so plain node runs
// it in tests. the installer has ended with status 4: every other step is done and an agent the
// person said yes to is not signed in. this asks the operator's own `sign-in` command what to run
// (Facilitator's own copy of each chosen agent with the words that sign in, the clean
// environment to run it in, and where each sign-in stands), so that the app works out no path
// and no environment of its own and what the sign-in writes is what the operator reads. each
// agent that needs it is signed in in turn, Claude Code first: the page slides its second box
// in, the program runs in a pseudo terminal in it (through the setup view's own shells), and
// when it ends, whatever its exit, the operator is asked again and its read of that agent's
// sign-in decides; the program's own output is never read. a failure leaves the box on screen
// with the button that runs the command again, or, where another chosen agent can still be
// signed in, the question whether to continue without this one, whose yes is recorded as a no
// for it by the operator. once every agent is dealt with the box is told to slide out, and the page says
// when it has, which is when this says it is finished. nothing the box shows is logged or
// reported: its output holds the sign-in page's one-time address.
// Settings uses the same runner for one agent at a time, in the agent's row on the board's page
// (settings-sign-in.ts): words name that agent (--agent NAME) so that each ask is about it alone,
// no question whether to continue without it is asked after a failure (offerSkip), there is no
// install box to write into, the log's lines are Settings' own (logKind), and the box has an x that
// ends the program at once (end): no failure line and its exit not counted. where Facilitator's
// current copy of the agent is not downloaded (the operator answers no program for it) the runner
// first runs the operator's download in the same box, then asks again and signs in without clearing
// it; where the operator cannot be asked at all the box still opens, and says the sign-in could not
// start, with Try again, which asks again
const path: typeof import("node:path") = require("node:path");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { SIGN_IN_LAYOUT, SIGN_IN_WORDS, SIGN_IN_AGENTS, signInLine, installLine }: import("./pure/setup").Api = require("./pure/setup");

const HELPER_MS = 60000;            // the longest the sign-in command may take
const HELPER_BUFFER = 1024 * 1024;  // and the most it may say
const WARNING = "⚠ ";

// the operator's sign-in command, run with the environment the operator is started with:
// words are what follows `--folder`'s value; the answer is the command's one line of JSON, or
// an error that says what the command said
function operatorCommand(folder: string, words: string[]) {
  const python = path.join(folder, "data", ".venv", "bin", "python3");
  const program = path.join(folder, "app", "agent_operator", "agent_operator.py");
  const operator = path.join(folder, "data", "operator");
  return { python, argv: [python, "-B", program, "sign-in", "--folder", operator, ...words] };
}

function execFileHelper(folder: string): RunHelper {
  return (words, env) => new Promise((done, fail) => {
    const { python, argv } = operatorCommand(folder, words);
    execFile(python, argv.slice(1),
             { cwd: folder, env: env as NodeJS.ProcessEnv, timeout: HELPER_MS, maxBuffer: HELPER_BUFFER, encoding: "utf8" },
             (error, stdout, stderr) => {
               if (!error) { done(String(stdout)); return; }
               const said = String(stdout).trim().split("\n").pop() || String(stderr).trim().split("\n").pop() || "";
               fail(new Error(said || error.message));
             });
  });
}

// the sign-in command's answer, checked
function readAnswer(text: string, noProgram = false): SignInAnswer {
  let said: unknown;
  try { said = JSON.parse(text); } catch (e) { said = null; }
  const answer = said as SignInAnswer | null;
  const strings = (list: unknown) => Array.isArray(list) && list.every(item => typeof item === "string");
  if (!answer || typeof answer !== "object" || !answer.env || typeof answer.env !== "object" ||
      !Object.values(answer.env).every(value => typeof value === "string") || !Array.isArray(answer.agents) ||
      !answer.agents.every(a => a && typeof a.name === "string" && typeof a.label === "string" &&
                                ((strings(a.argv) && a.argv!.length > 0) || (noProgram && a.argv === null)) && typeof a.state === "string"))
    throw new Error("The sign-in command gave an answer the app could not read.");
  return answer;
}

class SignInRunner {
  declare folder: string;
  declare env: EnvVars;
  declare shells: InstanceType<import("./shells").Api["Shells"]>;
  declare send: (message: SetupMessage) => void;
  declare writeInstall: ((text: string) => void) | null;
  declare log: Logger;
  declare runHelper: RunHelper;
  declare onFinished: () => void;
  declare onBroken: (detail: string) => void;
  declare holdMs: number;
  // what follows --folder DIR in every ask (Settings: --agent NAME), whether a failure asks the
  // question whether to continue without the agent, what the log's lines are of, and the x's
  // spoken words the box is sent (none: no x)
  declare words: string[];
  declare offerSkip: boolean;
  declare logKind: string;
  declare closeWords: string;
  // "preparing": the operator is being asked again, or its copy of the agent is downloading in the box
  declare phase: "idle" | "starting" | "opening" | "preparing" | "running" | "checking" | "failed" | "holding" | "closing" | "ended";
  // whether the operator has answered for this agent (Settings: it may not have, and is asked again)
  declare asked: boolean;
  // whether the shell running now is the operator's download and not the sign-in
  declare downloading: boolean;
  // the agents still to sign in, the one in the box first
  declare queue: SignInAgent[];
  // every agent still chosen, signed in or not
  declare chosen: string[];
  // what the sign-in command said to run the programs with
  declare helperEnv: Environment;
  // the program's shell, while it runs
  declare id: number | null;
  declare size: { cols: number; rows: number };
  // the person pressed "Open the page again": the exit that follows is no failure
  declare restart: boolean;
  // each run of a program, so a late answer for an earlier one is dropped
  declare generation: number;
  // the box's button's words and the question asked under it after a failure, as last sent, for a
  // test run to read
  declare button: string | null;
  declare question: string | null;
  // whether a line of this has gone into the install box yet
  declare wrote: boolean;
  declare timer: NodeJS.Timeout | null;
  constructor({ folder, env, shells, send, writeInstall = null, log = () => {}, runHelper, onFinished, onBroken, holdMs,
                words = [], offerSkip = true, logKind = "setup", closeWords = "" }: SignInRunnerOptions) {
    Object.assign(this, { folder, env, shells, send, writeInstall, log, onFinished, onBroken, words, offerSkip, logKind, closeWords });
    this.asked = false;
    this.downloading = false;
    this.runHelper = runHelper || execFileHelper(folder);
    this.holdMs = holdMs === undefined ? SIGN_IN_LAYOUT.DONE_HOLD_MS : holdMs;
    this.phase = "idle";
    this.queue = [];
    this.chosen = [];
    this.helperEnv = {};
    this.id = null;
    this.size = { cols: 80, rows: 24 };
    this.restart = false;
    this.generation = 0;
    this.button = null;
    this.question = null;
    this.wrote = false;
    this.timer = null;
  }

  // the operator's own answer, checked; where words name an agent its program may be none (the
  // copy is not downloaded)
  ask(words: string[]): Promise<SignInAnswer> {
    return this.runHelper(words, this.env).then(text => readAnswer(text, this.words.length > 0));
  }

  // the answer taken: the environment to run the programs in, the agents chosen, and the ones that
  // still need a sign-in
  adopt(answer: SignInAnswer) {
    this.helperEnv = answer.env;
    this.chosen = answer.agents.map(a => a.name);
    this.queue = answer.agents.filter(a => a.state !== "ok");
    this.asked = true;
  }

  // the installer has ended with status 4 (or Settings asks): ask what there is to sign in to, and begin.
  // "opening": the box was sent to be opened; "nothing": nothing is left to sign in to; "broken": the
  // operator could not be asked (the setup's own word for it, onBroken); "ignored": not at the start
  async begin(): Promise<"opening" | "nothing" | "broken" | "ignored"> {
    if (this.phase !== "idle") return "ignored";
    this.phase = "starting";
    let answer: SignInAnswer;
    try {
      answer = await this.ask(this.words);
    } catch (error) {
      if (this.phase !== "starting") return "ignored";
      const detail = error instanceof Error ? error.message : String(error);
      const name = this.words[0] === "--agent" ? this.words[1] : "";
      if (!SIGN_IN_AGENTS[name]) {
        this.phase = "ended";
        this.onBroken(detail);
        return "broken";
      }
      // Settings: the box still opens, and says the sign-in could not start, with Try again, which asks again.
      // what the operator said goes to the log alone
      this.log({ kind: this.logKind, event: "sign-in-not-started", agent: name, detail, level: "error" });
      this.chosen = [name];
      this.queue = [{ name, label: SIGN_IN_AGENTS[name], argv: null, state: "unread" }];
      this.open();
      return "opening";
    }
    if (this.phase !== "starting") return "ignored";
    this.adopt(answer);
    // signed in some other way since the installer looked: nothing to sign in to
    if (!this.queue.length) { this.phase = "ended"; this.onFinished(); return "nothing"; }
    this.open();
    return "opening";
  }

  // the words of the box for the agent in it
  box(agent: SignInAgent) {
    const waiting = SIGN_IN_WORDS.waiting[agent.name];
    return { title: SIGN_IN_WORDS.title(agent.label),
             lines: [...(waiting ? [waiting] : []), ...(agent.name === "claude" ? [SIGN_IN_WORDS.freePlan] : [])],
             button: SIGN_IN_WORDS.openAgain,
             ...(this.closeWords ? { close: this.closeWords } : {}) };
  }

  // the first agent: the box slides in, and the page says when it has and how big it is
  open() {
    this.phase = "opening";
    this.button = SIGN_IN_WORDS.openAgain;
    this.question = null;
    this.send({ type: "signin-open", ...this.box(this.queue[0]) });
  }

  // the page's box is in place and sized: the first program starts
  start(size: { cols?: number; rows?: number }) {
    if (this.phase !== "opening") return false;
    this.remember(size);
    this.launch();
    return true;
  }

  remember(size: { cols?: number; rows?: number } | undefined) {
    if (size && Number.isInteger(size.cols) && Number.isInteger(size.rows)) this.size = { cols: size.cols!, rows: size.rows! };
  }

  // the box for the agent at the head of the queue, emptied and titled, and its program started
  next() {
    this.send({ type: "signin-reset", ...this.box(this.queue[0]) });
    this.button = SIGN_IN_WORDS.openAgain;
    this.question = null;
    this.launch();
  }

  launch() {
    const agent = this.queue[0];
    this.generation += 1;
    if (agent.argv) this.spawn(agent, agent.argv, false);
    else this.prepare(agent);
  }

  // the program in a pseudo terminal: the agent's sign-in in the operator's clean environment, or (download)
  // the operator's download of its copy, which the page's box shows as it shows the sign-in
  spawn(agent: SignInAgent, argv: string[], download: boolean) {
    try {
      const home = this.helperEnv.HOME || process.env.HOME || "";
      const session = this.shells.startCommand({
        argv, cwd: download ? this.folder : home,
        env: download ? { ...this.env, TERM: "xterm-256color", COLORTERM: "truecolor" } : { ...this.helperEnv, TERM: "xterm-256color", COLORTERM: "truecolor" },
        cols: this.size.cols, rows: this.size.rows, lane: "sign-in",
      });
      this.id = session.id;
      this.downloading = download;
      this.phase = download ? "preparing" : "running";
      if (!download) this.log({ kind: this.logKind, event: "sign-in-started", agent: agent.name });
    } catch (error) {
      this.id = null;
      this.log({ kind: this.logKind, event: "sign-in-not-started", agent: agent.name,
                 detail: error instanceof Error ? error.message : String(error), level: "error" });
      this.fail(SIGN_IN_WORDS.failure.notStarted);
    }
  }

  // an agent with no program yet (Settings): the operator is asked again if it has not answered, and where
  // its copy is not downloaded the download runs in the box, and the sign-in follows it without the box
  // being cleared
  async prepare(agent: SignInAgent) {
    const generation = this.generation;
    this.phase = "preparing";
    if (!this.asked) {
      try {
        const answer = await this.ask(this.words);
        if (generation !== this.generation || this.phase !== "preparing") return;
        this.adopt(answer);
      } catch (error) {
        if (generation !== this.generation || this.phase !== "preparing") return;
        this.log({ kind: this.logKind, event: "sign-in-not-started", agent: agent.name,
                   detail: error instanceof Error ? error.message : String(error), level: "error" });
        this.fail(SIGN_IN_WORDS.failure.notStarted);
        return;
      }
      // signed in meanwhile: nothing to do but say so
      if (!this.queue.length) { this.signedIn(agent); return; }
    }
    const asked = this.queue[0];
    if (asked.argv) { this.spawn(asked, asked.argv, false); return; }
    const { argv } = operatorCommand(this.folder, ["--download", agent.name]);
    this.spawn(asked, argv, true);
  }

  // the download ended: ask again and sign in, or the sign-in could not start
  async downloaded(agent: SignInAgent, code: number) {
    const generation = this.generation;
    if (code !== 0) {
      this.log({ kind: this.logKind, event: "sign-in-not-started", agent: agent.name, detail: `the download ended with ${code}`, level: "error" });
      this.fail(SIGN_IN_WORDS.failure.notStarted);
      return;
    }
    try {
      this.adopt(await this.ask(this.words));
    } catch (error) {
      if (generation !== this.generation || this.phase !== "preparing") return;
      this.log({ kind: this.logKind, event: "sign-in-not-started", agent: agent.name,
                 detail: error instanceof Error ? error.message : String(error), level: "error" });
      this.fail(SIGN_IN_WORDS.failure.notStarted);
      return;
    }
    if (generation !== this.generation || this.phase !== "preparing") return;
    if (!this.queue.length) { this.signedIn(agent); return; }
    const asked = this.queue[0];
    if (asked.argv) this.spawn(asked, asked.argv, false);
    else this.fail(SIGN_IN_WORDS.failure.notStarted);
  }

  // the program's output, to the page's box; true when it was this one's
  data(id: number, text: string) {
    if (this.id === null || id !== this.id) return false;
    this.send({ type: "signin-data", text });
    return true;
  }

  // the program ended, whatever its exit; true when it was this one's
  exited(id: number, code: number, signal = 0) {
    if (this.id === null || id !== this.id) return false;
    this.id = null;
    if (this.downloading) {
      this.downloading = false;
      this.downloaded(this.queue[0], code);
      return true;
    }
    if (this.restart) {
      // "Open the page again" ended it: no failure, and the same command starts again
      this.restart = false;
      this.next();
      return true;
    }
    this.check(code, signal);
    return true;
  }

  // the operator's own read of the sign-in decides whether this agent is done
  async check(code: number, signal: number) {
    const agent = this.queue[0];
    const generation = this.generation;
    this.phase = "checking";
    let state = "unread";
    try {
      const found = (await this.ask(this.words)).agents.find(a => a.name === agent.name);
      if (found) state = found.state;
    } catch (error) { /* it could not be read: "unread" */ }
    if (generation !== this.generation || this.phase !== "checking") return;
    this.log({ kind: this.logKind, event: "sign-in-ended", agent: agent.name, code, state });
    if (state === "ok") this.signedIn(agent);
    else this.fail(signInLine(state, agent.name, agent.label, code, signal));
  }

  signedIn(agent: SignInAgent) {
    this.phase = "holding";
    this.button = null;
    this.question = null;
    const line = SIGN_IN_WORDS.signedIn(agent.label);
    this.send({ type: "signin-end", ok: true, line });
    this.inInstall(installLine(line));
    this.queue.shift();
    this.timer = setTimeout(() => this.moveOn(), this.holdMs);
  }

  // a failure line under the program's output, with the button that runs it again and, when
  // another chosen agent can still be signed in, the question whether to continue without this
  // one, which the page asks first (its No gives the button back)
  fail(why: string) {
    const agent = this.queue[0];
    this.phase = "failed";
    this.button = SIGN_IN_WORDS.tryAgain;
    this.question = this.offerSkip && this.chosen.some(name => name !== agent.name) ? SIGN_IN_WORDS.continueWithout(agent.label) : null;
    this.send({ type: "signin-end", ok: false, line: WARNING + why, button: this.button,
                ...(this.question ? { ask: { question: this.question, yes: SIGN_IN_WORDS.yes, no: SIGN_IN_WORDS.no } } : {}) });
  }

  // the next agent in the same box, cleared, or, with none left, the box slides out
  moveOn() {
    this.timer = null;
    if (this.phase !== "holding") return;
    if (this.queue.length) { this.next(); return; }
    this.phase = "closing";
    this.send({ type: "signin-close" });
  }

  // a line into the install box: the blank line that sets the first one apart from the step's own
  inInstall(text: string) {
    if (!this.writeInstall) return;
    this.writeInstall((this.wrote ? "" : "\r\n") + text);
    this.wrote = true;
  }

  // "Open the page again" (the program is waiting) or "Try again" (it failed): the same command
  // runs again, which opens a fresh sign-in page
  again(size?: { cols?: number; rows?: number }) {
    this.remember(size);
    if (this.phase === "running" && this.id !== null) {
      this.restart = true;
      this.shells.end(this.id).catch(() => {});
    } else if (this.phase === "failed") {
      this.next();
    }
  }

  // the x, Settings closing, the page leaving: the program ends now, with no failure line, its exit not
  // counted and nothing asked after it, and the runner is at an end (nothing more is sent or logged but
  // the one line)
  end() {
    if (this.phase === "idle" || this.phase === "ended") return;
    const agent = this.queue[0];
    this.stop();
    this.generation += 1;
    const id = this.id;
    this.id = null;
    this.downloading = false;
    this.restart = false;
    this.phase = "ended";
    this.button = null;
    this.question = null;
    if (id !== null) this.shells.end(id).catch(() => {});
    this.log({ kind: this.logKind, event: "sign-in-stopped", ...(agent ? { agent: agent.name } : {}) });
  }

  // Yes to "Would you like to continue without ...?": the operator records a no for this agent,
  // only while another chosen agent remains, and the box goes on with the next one or slides out
  async skipThis() {
    if (this.phase !== "failed" || !this.question) return;
    const agent = this.queue[0];
    this.phase = "starting";
    try {
      const answer = await this.ask(["--without", agent.name]);
      this.chosen = answer.agents.map(a => a.name);
    } catch (error) {
      this.log({ kind: this.logKind, event: "sign-in-skip-failed", agent: agent.name,
                 detail: error instanceof Error ? error.message : String(error), level: "error" });
      this.fail(SIGN_IN_WORDS.failure.notStarted);
      return;
    }
    this.log({ kind: this.logKind, event: "sign-in-skipped", agent: agent.name });
    this.inInstall(installLine(SIGN_IN_WORDS.wentOn(agent.label)));
    this.queue.shift();
    this.phase = "holding";
    this.moveOn();
  }

  // keys for the program, only from the page and only while it runs; typed after it ended
  // they are dropped
  write(text: unknown) {
    if (this.phase !== "running" || this.id === null || typeof text !== "string" || !text) return false;
    return this.shells.write(this.id, text);
  }

  resize(cols: number, rows: number) {
    this.remember({ cols, rows });
    if (this.id !== null) this.shells.resize(this.id, cols, rows);
  }

  // the page says the box has slid out: the sign-in is over
  closed() {
    if (this.phase !== "closing") return false;
    this.phase = "ended";
    this.button = null;
    this.question = null;
    this.onFinished();
    return true;
  }

  // whether a sign-in program runs now: the only time the sign-in pages' addresses are opened
  running() {
    return this.phase === "running";
  }

  // whether a sign-in is under way at all, which keeps the installer from starting again
  active() {
    return this.phase !== "idle" && this.phase !== "ended";
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // what a test run reads
  facts() {
    return { phase: this.phase, agent: this.queue.length ? this.queue[0].name : null, button: this.button, question: this.question,
             running: this.id !== null };
  }
}

module.exports = { SignInRunner, execFileHelper, operatorCommand, readAnswer, HELPER_MS } satisfies Api;
export type Api = { SignInRunner: typeof SignInRunner; execFileHelper: typeof execFileHelper; operatorCommand: typeof operatorCommand; readAnswer: typeof readAnswer; HELPER_MS: typeof HELPER_MS };
