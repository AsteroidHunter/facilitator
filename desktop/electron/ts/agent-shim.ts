// the entry of the utility process each agent's adapter runs in, on electron's own node
// (agent-host.js forks it with the adapter's entry file as its one argument). it makes
// the process look to the adapter as `node <entry>` does: process.stdin is a stream fed
// by the host's messages, one line each, which ends and closes as a closed pipe does
// when the host says the input is over (which is how each adapter knows to shut its own
// agent down), and process.argv is [execPath, entry]. the adapter writes to
// process.stdout as it always does, which the host reads through the process's stdout
// pipe. a node older than NODE_FLOOR is refused: claude-agent-acp declares node 22 or
// newer, and codex-acp's packages need 20 or newer
const { PassThrough }: typeof import("node:stream") = require("node:stream");
const { pathToFileURL }: typeof import("node:url") = require("node:url");

const NODE_FLOOR = 22;
const KEEP_ALIVE_MS = 1 << 30;   // a timer that holds the process open while input may come
const CLOSE_AFTER_MS = 1000;     // input that has ended and was not read to its end is closed after this

const entry = process.argv[process.argv.length - 1];
const major = Number(process.versions.node.split(".")[0]);
if (!(major >= NODE_FLOOR)) {
  process.stderr.write(`this app's Node is ${process.versions.node}, and the agents need Node ${NODE_FLOOR} or newer\n`);
  process.exit(1);
}

const input = new PassThrough();
// a message port does not hold the process open by itself; the adapters count on their
// standard input to, as a pipe would
const keepAlive = setInterval(() => {}, KEEP_ALIVE_MS);
let over = false;

function inputOver() {
  if (over) return;
  over = true;
  clearInterval(keepAlive);
  input.end();
  setTimeout(() => input.destroy(), CLOSE_AFTER_MS).unref();
}

Object.defineProperty(process, "stdin", { configurable: true, enumerable: true, get: () => input });
process.parentPort.on("message", event => {
  const data: unknown = event.data;
  if (!data || typeof data !== "object") return;
  const said = data as { line?: unknown; end?: unknown };
  if (typeof said.line === "string") {
    if (!over) input.write(said.line + "\n");
  } else if (said.end === true) {
    inputOver();
  }
});
process.argv = [process.execPath, entry];
import(pathToFileURL(entry).href).catch((error: unknown) => {
  process.stderr.write(`the agent's adapter could not be loaded: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
