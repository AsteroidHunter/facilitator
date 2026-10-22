// the test-only hooks (root S16, S17), alive only while FACILITATOR_APP_PROFILE is
// set: globalThis.facilitatorTest for tests that drive the main process, and the
// command folder the engine hook writes into. the folder is watched with fs.watch,
// which on macOS is FSEvents for a folder, so nothing wakes the app between
// commands. each command file is read and deleted in name order; its answer is
// written to results/<same name> through a temporary file and a rename. commands
// run side by side, so a capture is answered while a long probe still runs
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { parseCommand }: import("./pure/commands").Api = require("./pure/commands");

function writeAtomic(file: string, text: string) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function installTestHooks({ profile, test, actions, log }: TestHooksOptions) {
  globalThis.facilitatorTest = test;
  writeAtomic(path.join(profile, "app-instance.json"), JSON.stringify({ pid: process.pid, exe: process.execPath }) + "\n");
  const dir = path.join(profile, "commands");
  const results = path.join(dir, "results");
  fs.mkdirSync(results, { recursive: true });

  const answer = (name: string, result: object) => {
    try { writeAtomic(path.join(results, name), JSON.stringify(result)); } catch (e) { /* the profile went away */ }
  };

  const take: (name: string) => void = name => {
    const file = path.join(dir, name);
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
      fs.unlinkSync(file);
    } catch (e) {
      return;   // another listing took it
    }
    const command = parseCommand(text);
    log({ kind: "window", event: "test-command", verb: command.verb || "invalid" });
    if (command.error) {
      answer(name, { ok: false, error: command.error });
      return;
    }
    if (command.verb === "quit-menu") {
      // the answer goes first: once the app quits there is nobody left to write it
      answer(name, { ok: true, value: { ok: true, t: Date.now() } });
      actions.quitMenu();
      return;
    }
    Promise.resolve()
      .then(() => actions[command.verb!](command))
      .then(value => answer(name, { ok: true, value }),
            error => answer(name, { ok: false, error: String((error && error.message) || error) }));
  };

  let listing = false;
  let again = false;
  const list = () => {
    if (listing) {
      again = true;
      return;
    }
    listing = true;
    try {
      do {
        again = false;
        let names: string[] = [];
        try { names = fs.readdirSync(dir).filter(n => n.endsWith(".json")).sort(); } catch (e) { names = []; }
        for (const name of names) take(name);
      } while (again);
    } finally {
      listing = false;
    }
  };
  const watcher = fs.watch(dir, () => list());
  watcher.on("error", () => {});
  list();

  // the guard's event names as the app received them, with the app's clock, so a run
  // with no driver can still show the guard said bye (root 6.5); no texts, no pids
  const events = path.join(profile, "guard-events.jsonl");
  const note: (record: object) => void = record => {
    try { fs.appendFileSync(events, JSON.stringify({ ...record, t: Date.now() }) + "\n"); } catch (e) { /* gone */ }
  };
  return { close: () => watcher.close(), note };
}

module.exports = { installTestHooks } satisfies Api;
export type Api = { installTestHooks: typeof installTestHooks };
