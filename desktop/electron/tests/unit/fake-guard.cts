// a stand-in for the board guard that speaks its protocol, for the guard client's
// tests: argv[2] picks its behaviour, argv[3] is a file its input lines go to
const fs: typeof import("node:fs") = require("node:fs");
const readline: typeof import("node:readline") = require("node:readline");

const mode = process.argv[2] || "normal";
const record = process.argv[3];
const say: (event: Record<string, unknown>) => boolean = event => process.stdout.write(JSON.stringify(event) + "\n");
const note: (line: string) => void = line => { if (record) fs.appendFileSync(record, line + "\n"); };

say({ event: "hello", protocol: 1 });
if (mode === "crash") setTimeout(() => process.exit(3), 300);
else {
  say({ event: "probing" });
  setTimeout(() => say({ event: "ready", mode: "owned", url: "http://127.0.0.1:1/", pid: 42, ms: 5 }), 50);
}
readline.createInterface({ input: process.stdin }).on("line", line => {
  note(line);
  if (line === "retry") {
    say({ event: "probing" });
    say({ event: "ready", mode: "owned", url: "http://127.0.0.1:1/", pid: 43, ms: 5 });
  } else if (line === "quit") {
    if (mode === "hang") return;
    if (mode === "silent-quit") { setTimeout(() => process.exit(0), 100); return; }
    say({ event: "stopping" });
    say({ event: "stopped", ms: 7 });
    say({ event: "bye" });
    setTimeout(() => process.exit(0), 20);
  } else if (line === "detach") {
    // the board is left running: no stopping, no stopped, only bye
    say({ event: "bye" });
    setTimeout(() => process.exit(0), 20);
  }
}).on("close", () => {
  if (mode !== "hang") process.exit(0);
});
