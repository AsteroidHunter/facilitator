// `facilitator run` asks macOS whether this command may script Chrome once the
// board has opened a window. On a first launch that check can wait inside macOS
// for good, and Ctrl+C cannot end it. chrome_allowed gives it two seconds and
// counts no answer as "not allowed", so Chrome is just not brought forward.
//
// The macOS call is a stand-in: a fake CoreServices whose check either waits
// forever or answers at once. Each case runs in its own python with a time
// limit, so a check that hangs fails the test instead of stopping the run.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const path: typeof import("node:path") = require("node:path");

const CLI = path.resolve(__dirname, "..", "facilitator");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";

function ask(checkBody: string): Promise<{ error: Error | null; out: string }> {
  const code = `
import importlib.machinery, importlib.util, sys, threading, time
loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(CLI)})
spec = importlib.util.spec_from_loader(loader.name, loader)
cli = importlib.util.module_from_spec(spec)
loader.exec_module(cli)
class Fake:
    def __init__(self):
        for name in ("AECreateDesc", "AEDisposeDesc"):
            setattr(self, name, type("F", (), {"__call__": lambda s, *a: 0})())
        self.AEDeterminePermissionToAutomateTarget = type("C", (), {"__call__": lambda s, *a: ${checkBody}})()
cli.sys.platform = "darwin"
cli.ctypes.CDLL = lambda path: Fake()
cli.ctypes.POINTER = lambda t: t
cli.ctypes.byref = lambda x: x
start = time.time()
result = cli.chrome_allowed()
print(result, round(time.time() - start, 1))
sys.stdout.flush()
import os
os._exit(0)
`;
  return new Promise(resolve => {
    execFile(PYTHON, ["-c", code], { timeout: 8000 }, (error, stdout) => {
      resolve({ error, out: stdout.trim() });
    });
  });
}

test("a check that never answers returns in about two seconds and counts as not allowed", async () => {
  const { error, out } = await ask("threading.Event().wait()");
  assert.equal(error, null, "the check was still stuck after eight seconds");
  const [result, seconds] = out.split(" ");
  assert.equal(result, "False");
  assert.ok(Number(seconds) >= 1.5 && Number(seconds) < 4, `took ${seconds} seconds`);
});

test("a quick check still answers allowed, and a refusal still answers not allowed", async () => {
  const allowed = await ask("0");
  assert.equal(allowed.error, null);
  assert.equal(allowed.out.split(" ")[0], "True");
  assert.ok(Number(allowed.out.split(" ")[1]) < 1);
  const refused = await ask("-1744");
  assert.equal(refused.out.split(" ")[0], "False");
});
