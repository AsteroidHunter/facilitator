// the bridge qr as a terminal draws it. show_qr is loaded straight from the
// cli script and handed a fake stdout, so nothing touches tailscale, the
// network or a server; the address is invented
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const run = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || path.join(ROOT, "..", "data", ".venv", "bin", "python3");
const URL = "https://example-mac.tail0000.ts.net/m";
// the fixed 256-colour cube's black (16) on white (231): themes restyle only
// the sixteen palette slots, so these stay true black and white
const PAINT = "\x1b[38;5;16;48;5;231m";
const RESET = "\x1b[0m";

async function showQr(tty: boolean) {
  const result = await run(PYTHON, ["-c", [
    "import importlib.machinery, importlib.util, io, json, sys",
    "loader = importlib.machinery.SourceFileLoader('facilitator_cli', sys.argv[1])",
    "cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))",
    "loader.exec_module(cli)",
    "class Out(io.StringIO):",
    "    def isatty(self):",
    "        return sys.argv[3] == 'tty'",
    "out, real = Out(), sys.stdout",
    "sys.stdout = out",
    "try:",
    "    cli.show_qr(sys.argv[2])",
    "finally:",
    "    sys.stdout = real",
    "print(json.dumps(out.getvalue()))",
  ].join("\n"), path.join(ROOT, "facilitator"), URL, tty ? "tty" : "pipe"], { cwd: ROOT });
  return JSON.parse(result.stdout);
}

async function rendered(): Promise<string[]> {
  const result = await run(PYTHON, ["-c",
    "import json, qr, sys; print(json.dumps(qr.render(qr.encode(sys.argv[1]))))", URL],
  { cwd: ROOT });
  return JSON.parse(result.stdout);
}

test("on a terminal every QR line is painted true black on true white and reset", async () => {
  const lines = await rendered();
  assert.ok(lines.length > 0);
  const output = await showQr(true);
  assert.equal(output, lines.map(line => "  " + PAINT + line + RESET + "\n").join(""));
  assert.doesNotMatch(output, /\x1b\[30;107m/, "the theme's palette black on bright white came back");
  assert.doesNotMatch(output, /https:\/\//, "the private address was printed outside the QR");
});

test("piped, the QR lines stay bare characters with no colour codes", async () => {
  const lines = await rendered();
  const output = await showQr(false);
  assert.equal(output, lines.map(line => "  " + line + "\n").join(""));
  assert.doesNotMatch(output, /\x1b/);
});

// show_way_in, the code and what stands under it, as Terminal and the Facilitator app's box get it: the app's
// setup runs the phone's steps with FACILITATOR_INSTALL_FROM_APP=1 in a window of known width
async function wayIn(app: boolean, columns: number) {
  const result = await run(PYTHON, ["-c", [
    "import importlib.machinery, importlib.util, io, json, sys",
    "loader = importlib.machinery.SourceFileLoader('facilitator_cli', sys.argv[1])",
    "cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))",
    "loader.exec_module(cli)",
    "cli.box_columns = lambda: int(sys.argv[3])",
    "out, real = io.StringIO(), sys.stdout",
    "sys.stdout = out",
    "try:",
    "    cli.show_way_in(sys.argv[2])",
    "finally:",
    "    sys.stdout = real",
    "print(json.dumps(out.getvalue()))",
  ].join("\n"), path.join(ROOT, "facilitator"), URL, String(columns)],
  { cwd: ROOT, env: { ...process.env, ...(app ? { FACILITATOR_INSTALL_FROM_APP: "1" } : { FACILITATOR_INSTALL_FROM_APP: "" }) } });
  return JSON.parse(result.stdout) as string;
}

test("Terminal gets the code, its line and the command that sends the phone away, as it always did", async () => {
  const lines = await rendered();
  assert.equal(await wayIn(false, 59),
    lines.map(line => "  " + line + "\n").join("") +
    "\nScan the QR code to access facilitator on your phone 🦑\n" +
    "\nRun `facilitator bridge off` to sever the phone session.\n");
});

test("the app's box gets the code and one line under it, with the name capitalised and no command to type", async () => {
  const out = (await wayIn(true, 59)).split("\n");
  const words = "Scan the QR code to access Facilitator on your phone 🦑";
  assert.equal(out.pop(), "", "the output ends on a line end");
  const last = out[out.length - 1];
  assert.equal(last.trim(), words, "the line under the code");
  assert.ok(last.length < 59, "the line does not fill the row");
  assert.equal(out[out.length - 2], "", "one blank row between the code and its line");
  assert.doesNotMatch(out.join("\n"), /bridge off|Terminal|sever/);
  // both stand in the middle of the 59 columns (the squid is two columns wide): the same room each side, to a column
  const lead = last.length - last.trimStart().length;
  assert.ok(Math.abs(lead - (59 - lead - (words.length + 1))) <= 1, `the line is ${lead} columns in`);
  const code = out.slice(0, out.length - 2);
  assert.ok(code.length > 10);
  const left = Math.min(...code.filter(line => line.trim()).map(line => line.length - line.trimStart().length));
  const right = Math.max(...code.map(line => line.trimEnd().length));
  assert.ok(Math.abs(left - (59 - right)) <= 1, `the code is ${left} columns in and ${59 - right} from the edge`);
});

test("the app's box as wide as the installer's (47 columns) breaks the line under the code in two even lines, both in the middle, never one word alone", async () => {
  const out = (await wayIn(true, 47)).split("\n");
  assert.equal(out.pop(), "");
  const lines = out.slice(-2);
  assert.equal(out[out.length - 3], "", "one blank row between the code and its line");
  assert.equal(lines.map(line => line.trim()).join(" "), "Scan the QR code to access Facilitator on your phone 🦑");
  const width = (line: string) => line.length + (line.includes("🦑") ? 1 : 0);
  for (const line of lines) {
    const lead = line.length - line.trimStart().length;
    assert.ok(lead + width(line.trim()) <= 47, `${JSON.stringify(line)} is wider than the box`);
    assert.ok(Math.abs(lead - (47 - width(line.trim()) - lead)) <= 1, `${JSON.stringify(line)} is not in the middle`);
  }
  assert.ok(lines[0].trim().split(" ").length >= 3 && lines[1].trim().split(" ").length >= 3, "a word stands alone");
  assert.ok(Math.abs(width(lines[0].trim()) - width(lines[1].trim())) <= 8, "the two lines are not of even width");
});

test("the app's box with no terminal size to go by draws the code two columns in, as before", async () => {
  const lines = await rendered();
  const out = (await wayIn(true, 0)).split("\n");
  assert.deepEqual(out.slice(0, lines.length), lines.map(line => "  " + line));
  assert.equal(out[out.length - 2], "Scan the QR code to access Facilitator on your phone 🦑", "one line, not broken, where the width is not known");
});
