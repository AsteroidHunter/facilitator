// ./install.sh from the first check to the closing message: Claude Code or
// Codex, a private Python through uv, the optional phone client
// (Tailscale, then the app password), the command and skill, then the end.
// Each run is on a throwaway home and copy of the checkout with fake commands
// on PATH (see installer-sandbox.cts), and the questions are answered through a
// pseudo terminal, so nothing real is looked up, installed or downloaded.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs/promises") = require("node:fs/promises");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const path: typeof import("node:path") = require("node:path");
const { sandbox, root }: import("./installer-sandbox.cts").Api = require("./installer-sandbox.cts");

const URLS = {
  tailscale: "https://tailscale.com/download",
};
const PASSWORD = "Sandbox-pass-2026!";
const PHONE = "Would you like to use the phone client? (y / n) ";
const BOTH = "Is Tailscale installed on both your devices? (y / n) ";
const ANSWER = "answer: ";
const PASSWORDS: InstallerSandboxStep[] = [["App password (input hidden): ", PASSWORD + "\n"], ["Confirm app password (input hidden): ", PASSWORD + "\n"]];
const CLOSING = "✦ Facilitator is ready!\n\nNext steps:\n\n1. Open a new terminal window\n2. Install the Mac app: facilitator app install\n"
  + "3. Open the Facilitator app, or run: facilitator run\n4. Complete the quick onboarding to start using the Facilitator!";
// a developer's folder (--dev) builds no app, so its next steps name Facilitator Uno instead
const DEV_CLOSING = "✦ Facilitator is ready!\n\nNext steps:\n\n1. Open a new terminal window\n"
  + "2. Start the board for your phone and agents: facilitator run\n"
  + "3. To see it on your Mac, set up Facilitator Uno from this folder, as desktop/electron/README.md says\n";

async function using(options: InstallerSandboxOptions, body: (f: InstallerSandbox) => Promise<void>) {
  const f = await sandbox(options);
  try { await body(f); } finally { await f.clean(); }
}

const NOTHING_MADE = ["repo/.venv", "repo/run.config.json", "repo/seed.json", "home/.local", "home/.claude", "home/.agents", "home/.zshrc"];
async function assertNothingChanged(f: InstallerSandbox) {
  for (const name of NOTHING_MADE) assert.equal(await f.has(path.join(f.dir, name)), false, `${name} was made`);
  assert.deepEqual(await fs.readdir(f.home), [], "the home folder was touched");
}

function assertSections(text: string, titles: string[]) {
  const lines = text.split("\n");
  let last = -1;
  for (const title of titles) {
    const at = lines.indexOf(title);
    assert.ok(at > last, `${title} is missing or out of order`);
    assert.equal(lines[at - 1], "", `no blank line before ${title}`);
    assert.equal(lines[at + 1], "─".repeat([...title].length), `the rule under ${title}`);
    assert.equal(lines[at + 2], "", `no blank line after the rule under ${title}`);
    last = at;
  }
  assert.doesNotMatch(text, /\n\n\n/, "two blank lines in a row");
}

const INTRO = "Facilitator works with a paid Claude plan or a ChatGPT plan.\n\n";
const USE_CLAUDE = "Do you have a paid Claude plan? (y / n) ";
const USE_CODEX = "Do you have a ChatGPT plan? (y / n) ";
const NEEDS = "⚠ Facilitator needs a paid Claude plan or a ChatGPT plan. Run setup again once you have one.\n\n"
  + "Claude plans: https://claude.com/pricing\nChatGPT plans: https://chatgpt.com/pricing\n";

test("no to both stops with the line that says a plan is needed, the two plan pages, changes nothing, and downloads nothing", async () => {
  await using({}, async f => {
    const { code, text } = await f.terminal([[USE_CLAUDE, "n"], [USE_CODEX, "n"]], [], { answers: "" });
    assert.equal(code, 1, text);
    assert.ok(text.includes("1. Your plan\n────────────\n\n" + INTRO
      + `${USE_CLAUDE}n\n${USE_CODEX}n\n\n${NEEDS}`), text);
    assert.ok(text.endsWith(NEEDS), "nothing follows the plan pages:\n" + text);
    assert.doesNotMatch(text, /terminal|install Claude|install Codex|docs\/en\/setup|codex\/cli/i, "no Terminal and no CLI install pages");
    assert.doesNotMatch(text, /2\. Python/);
    assert.deepEqual(await f.calls(), [], "nothing was looked up, run or downloaded");
    await assertNothingChanged(f);
  });
});

test("the four answers: yes and no, no and yes, both yes each go on and name the agents to download", async () => {
  for (const [answers, call, ready] of [
    ["yn", "agents --claude y --codex n", ["Claude Code"]],
    ["ny", "agents --claude n --codex y", ["Codex"]],
    ["yy", "agents --claude y --codex y", ["Claude Code", "Codex"]],
  ] as [string, string, string[]][]) {
    await using({}, async f => {
      const { code, text, unsent } = await f.terminal([[PHONE, "n"]], [], { answers });
      assert.equal(code, 0, `${answers}: ${text}`);
      assert.deepEqual(unsent, []);
      assert.ok(text.includes("1. Your plan\n────────────\n\n" + INTRO
        + `${USE_CLAUDE}${answers[0]}\n${USE_CODEX}${answers[1]}\n\n`), text);
      assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")), [call]);
      for (const name of ["Claude Code", "Codex"]) {
        assert.equal(text.includes(`✓ Facilitator's copy of ${name} is ready.`), ready.includes(name), `${answers} ${name}: ${text}`);
      }
      assert.doesNotMatch(text, /(Claude Code|Codex) found\./, "the old check for an installed agent is gone");
      assert.match(text, /\n2\. Python\n/);
      assert.ok(text.indexOf("✓ Packages installed.") < text.indexOf("is ready."), "the download comes after the Python step:\n" + text);
      for (const name of ready) assert.ok(text.includes(`\r⠋ Downloading Facilitator's copy of ${name}\r✓ Facilitator's copy of ${name} is ready.\n`), `${answers} ${name} turns its spinner line into the tick line:\n${text}`);
      assert.doesNotMatch(text, /Downloading Facilitator's copy of [A-Za-z ]+\n/, "no second, plain line");
    });
  }
});

test("a key that is not y or n is ignored until one comes", async () => {
  await using({}, async f => {
    const { code, text, unsent } = await f.terminal([[USE_CLAUDE, "xq\n Y"], [USE_CODEX, "7N"], [PHONE, "n"]], [], { answers: "" });
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assert.ok(text.includes(`${USE_CLAUDE}y\n${USE_CODEX}n\n`), text);
    assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")), ["agents --claude y --codex n"]);
  });
});

test("input that ends before a key stops setup before anything is changed", async () => {
  await using({}, async f => {
    for (const input of ["", "y"]) {
      const { code, text } = await f.piped([], { input });
      assert.equal(code, 1, text);
      assert.ok(text.includes("⚠ No answer was read. Nothing was changed.\n"), text);
      assert.doesNotMatch(text, /2\. Python|install\.sh again|in a terminal/);
    }
    assert.deepEqual(await f.calls(), []);
    await assertNothingChanged(f);
  });
});

test("a download that cannot finish stops setup with its reason, and the copies already made stay", async () => {
  await using({ download: "fails" }, async f => {
    const { code, text } = await f.piped([], { answers: "yy" });
    assert.equal(code, 1, text);
    assert.ok(text.includes("✓ Packages installed.\nDownloading Facilitator's copy of Claude Code\n⚠ Facilitator's copy of Claude Code could not be downloaded: the server said 404.\n"), text);
    assert.ok(text.includes("Downloading Facilitator's copy of Claude Code\n"), text);
    assert.doesNotMatch(text, /⠋|\r/, "a pipe gets no spinner and no carriage return");
    assert.doesNotMatch(text, /3\. Mobile app|Facilitator is ready/);
    assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")), ["agents --claude y --codex y"]);
  });
});

test("in Terminal a yes that is not signed in stops setup, after the download, with the line the check gives", async () => {
  await using({ download: "unsigned" }, async f => {
    const { code, text } = await f.piped();
    assert.equal(code, 1, text);
    assert.ok(text.includes("Downloading Facilitator's copy of Claude Code\n"), text);
    assert.ok(text.includes("⚠ Claude Code is not signed in on this machine. Sign in to it, then run setup again.\n"), text);
    assert.doesNotMatch(text, /3\. Mobile app|4\. Signing in|Facilitator is ready/);
  });
});

test("piped, each download shows a plain Downloading line then its ready line: no spinner frame, no carriage return", async () => {
  await using({}, async f => {
    const { code, text } = await f.piped([], { answers: "yy" });
    assert.equal(code, 0, text);
    assert.ok(text.includes("✓ Packages installed.\nDownloading Facilitator's copy of Claude Code\n✓ Facilitator's copy of Claude Code is ready.\nDownloading Facilitator's copy of Codex\n✓ Facilitator's copy of Codex is ready.\n\n3. Mobile app\n"), text);
    assert.doesNotMatch(text, /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]|\r/);
  });
});

test("on a terminal a failed download clears its spinner line and shows the failure line", async () => {
  await using({ download: "fails" }, async f => {
    const { code, text } = await f.terminal([], [], { answers: "yn" });
    assert.equal(code, 1, text);
    assert.ok(text.includes("\r⠋ Downloading Facilitator's copy of Claude Code\r⚠ Facilitator's copy of Claude Code could not be downloaded: the server said 404.\n"), text);
  });
});

test("on a terminal the spinner line shows how much of a copy has come down, each count in place of the one before, and ends as the tick line", async () => {
  await using({ download: "counts" }, async f => {
    const { code, text } = await f.terminal([[PHONE, "n"]], [], { answers: "yn" });
    assert.equal(code, 0, text);
    assert.match(text, /\r[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Downloading Facilitator's copy of Claude Code: 0 of 188 MB/, text);
    assert.match(text, /\r[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Downloading Facilitator's copy of Claude Code: 45 of 188 MB/, text);
    assert.ok(text.indexOf("0 of 188 MB") < text.indexOf("45 of 188 MB"), text);
    assert.ok(text.includes("\r✓ Facilitator's copy of Claude Code is ready.\n"), text);
    assert.doesNotMatch(text, /MB\n/, "a count is never a line of its own:\n" + text);
  });
});

test("piped, the installer asks for no count and shows the plain Downloading line as before", async () => {
  await using({ download: "counts" }, async f => {
    const { code, text } = await f.piped([], { answers: "yn" });
    assert.equal(code, 0, text);
    assert.ok(text.includes("✓ Packages installed.\nDownloading Facilitator's copy of Claude Code\n✓ Facilitator's copy of Claude Code is ready.\n"), text);
    assert.doesNotMatch(text, /\bMB\b/);
  });
});

test("a second run asks again and rewrites the answers", async () => {
  await using({}, async f => {
    assert.equal((await f.piped([], { answers: "yn" })).code, 0);
    assert.equal((await f.piped([], { answers: "ny" })).code, 0);
    assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")),
      ["agents --claude y --codex n", "agents --claude n --codex y"]);
  });
});

test("the installer asks nothing about Chrome and looks nothing up", async () => {
  await using({}, async f => {
    const { code, text } = await f.piped();
    assert.equal(code, 0, text);
    assert.doesNotMatch(text, /Chrome/);
    assert.deepEqual((await f.calls()).filter(line => /^(mdfind|open)/.test(line)), [], "Chrome was looked up");
  });
});

test("a full run with no phone client makes the private environment and the command, and asks nothing else", async () => {
  await using({}, async f => {
    const { code, text, unsent } = await f.terminal([[PHONE, "n"]]);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assertSections(text, ["1. Your plan", "2. Python", "3. Mobile app"]);
    assert.ok(text.includes("2. Python\n─────────\n\n"
      + "Setup installs what Facilitator needs when it is missing.\n\n"
      + "✓ uv found.\n"), text);
    assert.doesNotMatch(text, /runs this setup|only the tests need|--dev/, "a line about the setup's Python or about --dev was printed:\n" + text);
    assert.ok(text.includes("✓ uv found.\n✓ Python 3.14.10 environment ready.\n✓ Packages installed.\n"
      + "\r⠋ Downloading Facilitator's copy of Claude Code\r✓ Facilitator's copy of Claude Code is ready.\n\n3. Mobile app\n"), text);
    assert.doesNotMatch(text, /Setting up|Installing the packages|Board settings created|Starting board created/,
      "a line between the two ready lines was printed:\n" + text);
    assert.doesNotMatch(text, /fake uv|Board installed|Config lives beside|Environment created|Packages synced|Wrote run\.config/,
      "uv's own lines, a file name or a technical line was printed:\n" + text);
    assert.ok(text.includes("3. Mobile app\n─────────────\n\n"
      + "The phone client puts your board on your phone, over Tailscale and\n"
      + "behind an app password.\n\n"
      + `${PHONE}n\n\n✓ facilitator command and agent skill installed\n`
      + `Open a new terminal to use facilitator.\n\n`
      + `${CLOSING}\n\n`), text);
    assert.doesNotMatch(text, /Tailscale\n─|3\.1 Tailscale|3\.2 App password|App password/);
    assert.equal(await f.has(path.join(f.data, ".venv", "bin", "python")), true);
    for (const name of ["run.config.json", "seed.json"]) assert.equal(await f.has(path.join(f.data, name)), true, name);
    assert.equal(await fs.readlink(path.join(f.home, ".local/share/facilitator/bin/facilitator")), path.join(f.repo, "facilitator-command"));
    for (const host of [".claude", ".agents"])
      assert.equal(await fs.readlink(path.join(f.home, host, "skills", "facilitator")), path.join(f.repo, ".agents/skills/facilitator"));
    assert.equal(await f.has(path.join(f.home, ".claude", "settings.json")), false, "a status line entry was added");
    const calls = await f.calls();
    const at: (line: string) => number = line => calls.indexOf(line);
    assert.ok(at("uv python install --no-bin 3.14.10") >= 0, calls.join(" | "));
    assert.ok(at("uv python install --no-bin 3.14.10") < at("uv venv --clear --managed-python --python 3.14.10 .venv"),
      "the app's Python 3.14.10 comes from uv even with a good python3 here: " + calls.join(" | "));
    assert.ok(!calls.some(line => line.startsWith("uv python find")), "a good python3 runs the setup, so none is fetched for it");
    assert.equal(await fs.readFile(path.join(f.data, ".venv", "pyvenv.cfg"), "utf8"), "home = /fake\nversion_info = 3.14.10\n");
  });
});

test("phone client yes, Tailscale on both, HTTPS on: the question texts and the app password", async () => {
  await using({}, async f => {
    const { code, text, unsent } = await f.terminal([[PHONE, "Y"], [BOTH, "y"], [ANSWER, "y"], ...PASSWORDS]);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assertSections(text, ["3. Mobile app", "3.1 Tailscale", "3.2 App password"]);
    assert.ok(text.includes(`${PHONE}y\n\n3.1 Tailscale\n─────────────\n\n`
      + "Tailscale connects your phone to the board on your Mac privately,\n"
      + "without opening it to the internet. It is free.\n\n"
      + `${BOTH}y\n\n`
      + "Are HTTPS certificates switched on for your Tailscale account?\n\n"
      + "  y - yes!\n  n - no / I do not know\n\n"
      + `${ANSWER}y\n\n3.2 App password\n────────────────\n\n`
      + "Choose a strong password to log into your Facilitator phone app.\n"
      + "Use at least 11 characters, with a letter, a number and a symbol.\n\n"), text);
    assert.match(text, /\n✓ App password confirmed\.\n\n✓ facilitator command and agent skill installed\n/);
    assert.doesNotMatch(text, /Once installed|Turning on HTTPS|Would you like to install it now/);
    assert.ok(!text.includes(PASSWORD), "the password was echoed");
    assert.ok(text.endsWith(`${CLOSING}\n\n`) || text.endsWith(`${CLOSING}\n`), text.slice(-200));
  });
});

test("Tailscale not installed, install now: the link, the App Store, a key, then HTTPS off and how to switch it on", async () => {
  await using({}, async f => {
    const steps: InstallerSandboxStep[] = [[PHONE, "xq \ny"], [BOTH, "n"], [ANSWER, "y"], ["Once installed, press any key.", "x"], [ANSWER, "n"], ...PASSWORDS];
    const { code, text, unsent } = await f.terminal(steps);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assert.ok(text.includes(`${PHONE}y\n`), "keys that are not answers were not ignored");
    assert.ok(text.includes(`${BOTH}n\n\n`
      + "Would you like to install it now or later?\n\n"
      + "  y - yes, I would like to install it now\n"
      + "  n - no, I will install it later\n\n"
      + `${ANSWER}y\n\n`
      + `Get Tailscale for your Mac and your phone: ${URLS.tailscale}\n`
      + "On your phone, the App Store is the easiest place to get it.\n\n"
      + "Once installed, press any key.\n\n"
      + "Are HTTPS certificates switched on for your Tailscale account?\n\n"
      + "  y - yes!\n  n - no / I do not know\n\n"
      + `${ANSWER}n\n\n`
      + "Turning on HTTPS certificates is a one time step and quite simple:\n\n"
      + "Tailscale -> Network -> DNS -> Enable MagicDNS and allow HTTPS Certificates\n\n"
      + "3.2 App password\n"), text);
    assert.doesNotMatch(text, /\n\n\n/, "two blank lines in a row");
  });
});

test("Tailscale not installed, install later: a reminder, no HTTPS question, then the app password", async () => {
  await using({}, async f => {
    const { code, text, unsent } = await f.terminal([[PHONE, "y"], [BOTH, "n"], [ANSWER, "n"], ...PASSWORDS]);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assert.ok(text.includes(`${ANSWER}n\n\n`
      + "The phone client needs Tailscale on your Mac and your phone, with\n"
      + "HTTPS certificates switched on for your Tailscale account.\n\n"
      + "3.2 App password\n"), text);
    assert.doesNotMatch(text, /Are HTTPS certificates|Get Tailscale|Once installed|Turning on HTTPS/);
    assert.match(text, /✓ App password confirmed\./);
  });
});

test("a run with no terminal asks nothing, treats the phone client as no, and says so in one line", async () => {
  await using({}, async f => {
    const { code, text } = await f.piped();
    assert.equal(code, 0, text);
    assertSections(text, ["1. Your plan", "2. Python", "3. Mobile app"]);
    assert.ok(text.includes("3. Mobile app\n─────────────\n\n⊘ Skipped the phone client: there is no interactive terminal.\n\n"
      + "✓ facilitator command and agent skill installed\n"), text);
    assert.doesNotMatch(text, /Would you like|Is Tailscale|3\.1 Tailscale|3\.2 App password|App password|Tailscale/);
    assert.ok(text.endsWith(`${CLOSING}\n\n`), text.slice(-200));
  });
});

test("stopping at a question leaves the command alone, and running again finishes safely", async () => {
  await using({}, async f => {
    const stopped = await f.terminal([[PHONE, "\x03"]]);
    assertPlainExit(stopped, PHONE);
    assert.equal(await f.has(path.join(f.home, ".local")), false, "the command was linked before the question was answered");
    const again = await f.terminal([[PHONE, "n"]]);
    assert.equal(again.code, 0, again.text);
    assert.match(again.text, /✓ Environment found in \.venv \(Python 3\.14\.10\)\./);
    assert.ok(again.text.includes(CLOSING), again.text);
  });
});

// Ctrl+C anywhere ends the run the same way: a new line, one sentence on a line
// of its own and nothing after it, never a Python traceback, and status 130.
// `after` is the last thing printed before the keypress.
const EXITING = "Exiting facilitator installer.";
const literal: (text: string) => string = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function assertPlainExit(stopped: InstallerSandboxTerminalRun, after: string) {
  assert.equal(stopped.code, 130, stopped.text);
  // the terminal's own ^C may sit after the line or on a line of its own, but no blank line comes before the sentence
  assert.match(stopped.text, new RegExp(`${literal(after)}(\\n\\^C|\\^C)?\\n${literal(EXITING)}\\n$`), stopped.text.slice(-300));
  assert.equal(stopped.text.split(EXITING).length, 2, "the sentence was not printed exactly once:\n" + stopped.text);
  assert.doesNotMatch(stopped.text, /Traceback|KeyboardInterrupt|File "|\.py"/, "a traceback was printed:\n" + stopped.text);
  assert.doesNotMatch(stopped.text, /command and agent skill installed|Facilitator is ready/);
}

test("Ctrl+C at the first app password prompt exits with one plain sentence and no traceback", async () => {
  await using({}, async f => {
    const stopped = await f.terminal([[PHONE, "y"], [BOTH, "y"], [ANSWER, "y"], [PASSWORDS[0][0], "\x03"]]);
    assertPlainExit(stopped, PASSWORDS[0][0]);
    assert.equal(await f.has(path.join(f.home, ".local")), false, "the command was linked");
    assert.equal(await f.has(path.join(f.data, "bridge-auth.json")), false, "a password was saved");
  });
});

test("Ctrl+C at the confirm prompt exits the same way, and no password is saved", async () => {
  await using({}, async f => {
    const stopped = await f.terminal([[PHONE, "y"], [BOTH, "y"], [ANSWER, "y"], PASSWORDS[0], [PASSWORDS[1][0], "\x03"]]);
    assertPlainExit(stopped, PASSWORDS[1][0]);
    assert.ok(!stopped.text.includes(PASSWORD), "the password was echoed");
    assert.equal(await f.has(path.join(f.data, "bridge-auth.json")), false, "a password was saved");
  });
});

test("Ctrl+C in the middle of the package sync exits the same way and shows nothing the sync had printed", async () => {
  await using({ hang: "sync" }, async f => {
    const ready = "Python 3.14.10 environment ready.";
    const stopped = await f.terminal([[ready, "\x03"]]);
    assertPlainExit(stopped, ready);
    assert.ok(stopped.text.includes(ready + "\n^C\n"), "the keypress is echoed on its own line");
    assert.doesNotMatch(stopped.text, /syncing \(fake uv\)|✓ Packages installed/);
    assert.equal(await f.has(path.join(f.home, ".local")), false, "the command was linked");
  });
});

test("Ctrl+C at each of the shell's own questions exits with the same sentence", async () => {
  const PRESS = "Once installed, press any key.";
  for (const [steps, after] of [
    [[[PHONE, "\x03"]], PHONE],
    [[[PHONE, "y"], [BOTH, "\x03"]], BOTH],
    [[[PHONE, "y"], [BOTH, "n"], [ANSWER, "\x03"]], ANSWER],
    [[[PHONE, "y"], [BOTH, "n"], [ANSWER, "y"], [PRESS, "\x03"]], PRESS],
    [[[PHONE, "y"], [BOTH, "y"], [ANSWER, "\x03"]], ANSWER],
  ] as [InstallerSandboxStep[], string][]) {
    await using({}, async f => {
      const stopped = await f.terminal(steps);
      assertPlainExit(stopped, after);
      assert.equal(await f.has(path.join(f.home, ".local")), false, `${after}: the command was linked`);
    });
  }
});

test("Ctrl+C in the shell's own Python install exits with the same sentence and shows nothing uv printed", async () => {
  await using({ python: "missing", hang: "python" }, async f => {
    const provide = "uv will provide one for the private environment.";
    const stopped = await f.terminal([[provide, "\x03"]]);
    assertPlainExit(stopped, provide);
    assert.doesNotMatch(stopped.text, /installing Python \(fake uv\)|✓ Python 3\.14\.10 installed/);
    assert.equal(await f.has(path.join(f.data, ".venv")), false, ".venv was made");
  });
});

test("a second run on an installed copy keeps the password and the config and makes nothing again", async () => {
  await using({}, async f => {
    const first = await f.terminal([[PHONE, "y"], [BOTH, "y"], [ANSWER, "y"], ...PASSWORDS]);
    assert.equal(first.code, 0, first.text);
    const edited = '{"my": "edit"}\n';
    await fs.writeFile(path.join(f.data, "run.config.json"), edited);
    const before = (await f.calls()).length;
    const second = await f.terminal([[PHONE, "y"], [BOTH, "y"], [ANSWER, "y"]]);
    assert.equal(second.code, 0, second.text);
    assert.deepEqual(second.unsent, []);
    assert.match(second.text, /✓ Environment found in \.venv \(Python 3\.14\.10\)\.\n/);
    assert.match(second.text, /✓ run\.config\.json found\.\n✓ seed\.json found\./);
    assert.match(second.text, /3\.2 App password\n────────────────\n\n✓ Existing app password kept\. Use it to sign in on your phone\.\n\n/);
    assert.doesNotMatch(second.text, /App password \(input hidden\)|Open a new terminal to use facilitator/);
    assert.match(second.text, /\n✓ facilitator command and agent skill installed\n\n✦ Facilitator is ready!/);
    assert.equal(await fs.readFile(path.join(f.data, "run.config.json"), "utf8"), edited, "the config was rewritten");
    assert.ok(!(await f.calls()).slice(before).some(line => line.startsWith("uv venv")), "the environment was made again");
    assert.equal((await fs.readFile(path.join(f.home, ".zshrc"), "utf8").catch(() => "")).split("# >>> Facilitator installer >>>").length - 1, 1);
  });
});

test("with no Python it can use, uv is fetched and then a Python, and the environment is still private", async () => {
  for (const python of ["missing", "old"] as const) {
    await using({ python, uv: "curl" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 0, `${python}: ${text}`);
      assert.ok(text.includes("2. Python\n─────────\n\n"
        + "Setup installs what Facilitator needs when it is missing.\n\n"
        + "No Python this setup can use was found (it needs 3.9 or newer).\n"
        + "uv will provide one for the private environment.\n"
        + "uv is not installed. Installing it with the astral.sh installer\ninto your home.\n"), `${python}: ${text}`);
      assert.match(text, /\n✓ uv installed\.\n✓ Python 3\.14\.10 environment ready\.\n✓ Packages installed\.\nDownloading Facilitator's copy of Claude Code\n✓ Facilitator's copy of Claude Code is ready\.\n\n3\. Mobile app\n/);
      assert.doesNotMatch(text, /Installing Python|Python 3\.14\.10 installed|uv found|Setting up|Installing the packages|Board settings created|Starting board created/,
        "a line between the uv lines and the two ready lines was printed:\n" + text);
      assert.doesNotMatch(text, /Installed Python 3\.14\.10 \(fake uv\)/, "uv's own line was printed");
      const calls = (await f.calls()).filter(line => !line.startsWith("python3"));
      const at: (name: string) => number = name => calls.findIndex(line => line.startsWith(name));
      assert.ok(at("uv installer ran") >= 0, calls.join(" | "));
      assert.ok(at("uv installer ran") < at("uv python install --no-bin 3.14.10"), calls.join(" | "));
      assert.ok(at("uv python install --no-bin 3.14.10") < at("uv python find --managed-python 3.14.10"), calls.join(" | "));
      assert.ok(at("uv python find --managed-python 3.14.10") < at("uv venv --clear --managed-python --python 3.14.10 .venv"), calls.join(" | "));
      assert.equal(await f.has(path.join(f.data, ".venv", "bin", "python")), true);
    });
  }
});

// the python3 macOS ships: 3.9, without the scrypt the app password is hashed with
const APPLE_PYTHON = (() => {
  try {
    return require("node:child_process").execFileSync("/usr/bin/python3", ["-c",
      "import hashlib, sys; print(sys.version_info[:2] == (3, 9) and not hasattr(hashlib, 'scrypt'))"],
      { encoding: "utf8" }).trim() === "True";
  } catch {
    return false;
  }
})();

test("the python3 macOS ships runs the setup, and the app password is set on .venv's Python", { skip: !APPLE_PYTHON && "no /usr/bin/python3 3.9 without scrypt here" }, async () => {
  await using({ python: "apple" }, async f => {
    const { code, text, unsent } = await f.terminal([[PHONE, "y"], [BOTH, "y"], [ANSWER, "y"], ...PASSWORDS]);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assert.doesNotMatch(text, /runs this setup/, "the version of the Python that runs the setup was printed");
    assert.doesNotMatch(text, /No Python this setup can use/);
    assert.ok((await f.calls()).some(line => line.startsWith("apple python3")), "the Apple python3 did not run the setup");
    assert.match(text, /\n✓ App password confirmed\.\n/);
    assert.ok(!text.includes(PASSWORD), "the password was echoed");
    const auth = JSON.parse(await fs.readFile(path.join(f.data, "bridge-auth.json"), "utf8"));
    assert.match(auth.password, /^[0-9a-f]{128}$/, "no scrypt hash was written");
    const calls = await f.calls();
    assert.ok(calls.includes("apple python3 " + path.join(f.app, "facilitator")), "Apple's python3 did not run the setup");
    assert.ok(!calls.some(line => line.startsWith("uv python find")), "a Python was fetched for the setup anyway");
  });
});

const PROBE_SHA256 = require("node:crypto").createHash("sha256").update("x").digest("hex");

// both ways uv gets installed: by install.sh when no python3 can run the
// setup, and by the command when one can
for (const python of ["missing", "system"] as const) {
  test(`with no uv, uv's own installer runs, told to leave the shell profile alone, and Homebrew is never asked (${python} python3)`, async () => {
    await using({ python, uv: "curl", brew: true }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 0, text);
      assert.match(text, /uv is not installed\. Installing it with the astral\.sh installer\ninto your home\.\n✓ uv installed\./);
      assert.doesNotMatch(text, /downloading uv|installing to/, "the uv installer's own progress lines were printed:\n" + text);
      assert.doesNotMatch(text, /Homebrew|brew/, text);
      const calls = await f.calls();
      assert.ok(calls.some(line => /^curl --proto =https --tlsv1\.2 -LsSf https:\/\/astral\.sh\/uv\/0\.13\.8\/install\.sh/.test(line)), calls.join(" | "));
      assert.ok(!calls.some(line => /astral\.sh\/uv\/install\.sh/.test(line)), "the unpinned address was fetched");
      assert.ok(calls.includes("uv installer ran with UV_NO_MODIFY_PATH=1"), calls.join(" | "));
      assert.ok(!calls.some(line => line.startsWith("brew")), "Homebrew was used: " + calls.join(" | "));
      assert.equal(await f.has(path.join(f.data, ".venv", "bin", "python")), true);
    });
  });

  test(`a uv installer that fails stops with the installer's own line, then the end of what it printed (${python} python3)`, async () => {
    await using({ python, uv: "curl-fails" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 1, text);
      assert.match(text, /into your home\.\n\n⚠ The uv installer did not finish\.\n  Last lines from the uv installer:\n    installing to .*\.local\/bin\n    the fake uv installer could not write uv\n  Install uv yourself, then run \.\/install\.sh again\.\n$/);
      assert.doesNotMatch(text, /^(installing to|the fake uv installer)/m, "the installer's lines were printed as they came");
      assert.doesNotMatch(text, /✓ uv installed/);
      assert.equal(await f.has(path.join(f.data, ".venv")), false);
    });
  });

  test(`an empty download of the uv installer stops with the installer's own lines and nothing under them (${python} python3)`, async () => {
    await using({ python, uv: "curl-empty" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 1, text);
      assert.ok(text.endsWith("into your home.\n\n⚠ Could not download the uv installer.\n"
        + "  Check the internet connection, then run ./install.sh again.\n"), text);
      assert.doesNotMatch(text, /Last lines from|unbound variable/, text);
      assert.equal(await f.has(path.join(f.home, ".local", "bin", "uv")), false);
    });
  });

  test(`a Python install that fails stops with the installer's own line, then the end of what uv printed (${python} python3)`, async () => {
    await using({ python, fail: "python" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 1, text);
      const headline = python === "missing" ? "uv could not install Python." : "uv could not install Python 3.14.10.";
      assert.ok(text.endsWith(`\n⚠ ${headline}\n  Last lines from uv:\n    Downloading cpython (fake uv)\n`
        + "    error: could not fetch Python (fake uv)\n  See the output above, then run ./install.sh again.\n"), text);
      assert.doesNotMatch(text, /^(Downloading cpython|error: could not fetch)/m, "uv's lines were printed as they came");
      assert.equal(await f.has(path.join(f.data, ".venv")), false);
    });
  });

  test(`the uv installer is given a working sha256sum to check its own downloads with (${python} python3)`, async () => {
    await using({ python, uv: "curl" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 0, text);
      const calls = await f.calls();
      assert.ok(calls.includes(`uv installer checks with ${PROBE_SHA256}`), calls.join(" | "));
    });
  });

  test(`a uv installer that is not the expected one is refused and never run (${python} python3)`, async () => {
    await using({ python, uv: "curl-tampered" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 1, text);
      assert.match(text, /⚠ The uv installer from astral\.sh is not the one this checkout expects\.\n  Nothing was run\./);
      const calls = await f.calls();
      assert.ok(!calls.includes("a changed uv installer ran"), "the changed installer ran");
      assert.equal(await f.has(path.join(f.home, ".local", "bin", "uv")), false);
      assert.equal(await f.has(path.join(f.data, ".venv")), false);
    });
  });
}

test("a uv too old for Python 3.14.10 on PATH, as Homebrew's 0.11.18 is, is left alone: uv's own installer puts the pinned uv in the home folder and the run goes on with it", async () => {
  // the command's own check, and the installer's when it needs uv for a Python first
  for (const python of ["system", "missing"] as const) {
    await using({ python, uv: "curl", pathUv: "0.11.18", brew: true }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 0, `${python}: ${text}`);
      assert.ok(text.includes("uv 0.11.18 is too old to install Python 3.14.10.\n"
        + "Installing uv 0.13.8 with the astral.sh installer into your home.\n✓ uv installed.\n"), `${python}: ${text}`);
      assert.doesNotMatch(text, /upgrade it to|brew/, `${python}: ${text}`);
      const calls = await f.calls();
      assert.ok(calls.includes("uv installer ran with UV_NO_MODIFY_PATH=1"), calls.join(" | "));
      assert.ok(calls.some(line => /^curl --proto =https --tlsv1\.2 -LsSf https:\/\/astral\.sh\/uv\/0\.13\.8\/install\.sh/.test(line)), calls.join(" | "));
      assert.ok(!calls.some(line => line.startsWith("brew")), "Homebrew was used: " + calls.join(" | "));
      // the old uv on PATH is only asked its version, and never changed
      assert.deepEqual([...new Set(calls.filter(line => line.startsWith("path-uv")))], ["path-uv --version"], calls.join(" | "));
      assert.ok(calls.includes("uv venv --clear --managed-python --python 3.14.10 .venv"), calls.join(" | "));
      assert.equal(await f.has(path.join(f.home, ".local", "bin", "uv")), true);
      assert.equal(await f.has(path.join(f.data, ".venv", "bin", "python")), true);
    });
  }
});

test("a uv still too old after uv's own installer ran stops the run in one line before .venv is made", async () => {
  const LINE = " is too old to install Python 3.14.10: upgrade it to 0.13.6 or newer (uv self update), then run ./install.sh again.\n";
  for (const python of ["system", "missing"] as const) {
    await using({ python, uv: "curl", pathUv: "0.8.19", uvVersion: "0.13.5" }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 1, `${python}: ${text}`);
      assert.ok(text.includes("⚠ uv 0.8.19" + LINE), `${python}: ${text}`);
      const calls = await f.calls();
      assert.ok(!calls.some(line => /^(path-)?uv (python|venv|pip)/.test(line)), `${python}: uv was used anyway: ${calls.join(" | ")}`);
      assert.equal(await f.has(path.join(f.data, ".venv")), false);
    });
  }
  // the versions are compared as numbers: 0.13.10 is newer than 0.13.6
  for (const uvVersion of ["0.13.6", "0.13.10"]) {
    await using({ python: "missing", uvVersion }, async f => {
      const { code, text } = await f.piped();
      assert.equal(code, 0, `${uvVersion}: ${text}`);
      assert.doesNotMatch(text, /too old/);
    });
  }
});

test("a command or skill name that is already taken stops the run before the environment is made", async () => {
  await using({}, async f => {
    const link = path.join(f.home, ".claude/skills/facilitator");
    await fs.mkdir(link, { recursive: true });
    await fs.writeFile(path.join(link, "mine.txt"), "mine");
    const { code, text } = await f.piped();
    assert.equal(code, 1, text);
    assert.match(text, /already exists/);
    assert.equal(await f.has(path.join(f.data, ".venv")), false);
    assert.equal(await fs.readFile(path.join(link, "mine.txt"), "utf8"), "mine");
  });
});

test("a file already on the facilitator command's name stops the run in plain lines, before anything is made", async () => {
  await using({}, async f => {
    const bin = path.join(f.home, ".local/share/facilitator/bin/facilitator");
    await fs.mkdir(path.dirname(bin), { recursive: true });
    await fs.writeFile(bin, "something else\n");
    const { code, text } = await f.piped();
    assert.equal(code, 1, text);
    assert.ok(text.includes("Do you have a ChatGPT plan? (y / n) n\n\n"
      + `⚠ The facilitator command could not be set up: a file already exists at ${bin}.\n\n`
      + "Move or remove that file, then run ./install.sh again. Nothing was changed.\n"), text);
    assert.doesNotMatch(text, /Leaving it untouched|\n {2}\S/, "an indented line was printed");
    assert.equal(await f.has(path.join(f.data, ".venv")), false);
    assert.equal(await fs.readFile(bin, "utf8"), "something else\n");
  });
});

test("the help text is short, and the script has no Claude limits step and no em dash", async () => {
  await using({}, async f => {
    const { code, text } = await f.terminal([], ["--help"], { answers: "" });
    assert.equal(code, 0, text);
    assert.equal(text, "usage: ./install.sh [--dev]\n\nInstalls Facilitator on this Mac.\n\n  --dev   also install what the test suite needs (downloads the Node the app is pinned to)\n");
    assert.doesNotMatch(text, /limits/i);
    assert.deepEqual(await f.calls(), []);
    await assertNothingChanged(f);
  });
  // install.sh and the file it shares with `facilitator bridge setup`
  const source = (await fs.readFile(path.join(root, "..", "install.sh"), "utf8"))
    + (await fs.readFile(path.join(root, "installer-lib.sh"), "utf8"));
  assert.ok(!source.includes(String.fromCharCode(8212)), "an em dash");
  assert.doesNotMatch(source, /Claude limits|claude-statusline|statusline/i);
  for (const url of Object.values(URLS)) assert.ok(source.includes(url), url);
});

test("a normal run leaves the test packages out, even with node and npm here", async () => {
  await using({ node: true }, async f => {
    const { code, text } = await f.piped();
    assert.equal(code, 0, text);
    const calls = await f.calls();
    assert.ok(!calls.some(line => line.startsWith("npm")), "npm ran: " + calls.join(" | "));
    assert.equal(await f.has(path.join(f.app, "tests", "node_modules")), false);
    assert.equal(await f.has(path.join(f.repo, "node_modules")), false);
    assert.equal(await f.has(path.join(f.repo, "package.json")), false);
    assert.doesNotMatch(text, /npm|puppeteer|Test packages/);
  });
});

test("--dev adds the test packages from the lockfile in tests/, after the board's own", async () => {
  await using({ node: true }, async f => {
    const { code, text } = await f.piped(["--dev"]);
    assert.equal(code, 0, text);
    assert.match(text, /✓ Packages installed\.\n[^]*Installing the packages the tests need\.\n✓ Packages for the tests installed\.\n/);
    assert.doesNotMatch(text, /npm notice|added \d+ packages|package-lock/, "npm's own lines were printed");
    const calls = await f.calls();
    assert.ok(calls.includes("npm ci --ignore-scripts --no-audit --no-fund"), calls.join(" | "));
    assert.ok(calls.includes(`npm ran in ${path.join(f.app, "tests")}`), calls.join(" | "));
    assert.equal(calls.filter(line => line.startsWith("npm ") && !line.startsWith("npm ran")).length, 1, calls.join(" | "));
    assert.equal(await f.has(path.join(f.app, "tests", "node_modules", "puppeteer-core", "package.json")), true);
    assert.equal(await f.has(path.join(f.repo, "node_modules")), false, "the packages went into the checkout's root");
    assert.equal(await f.has(path.join(f.repo, "package.json")), false);
    assert.ok(text.includes(DEV_CLOSING), text);
    assert.doesNotMatch(text, /facilitator app install/, "a developer's folder was told to install the app, which does nothing there");
  });
});

test("the first next step opens the Facilitator app once this checkout's app is installed", async () => {
  await using({}, async f => {
    // the record facilitator app install writes, naming a bundle that is there
    const bundle = path.join(f.dir, "Facilitator.app");
    await fs.mkdir(bundle, { recursive: true });
    await fs.mkdir(f.data, { recursive: true });
    await fs.writeFile(path.join(f.data, "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
    const { code, text } = await f.piped();
    assert.equal(code, 0, text);
    assert.ok(text.includes("Next steps:\n\n1. Open the Facilitator app, or run: facilitator run\n"
      + "2. Complete the quick onboarding to start using the Facilitator!"), text);
  });
  // a record whose bundle is gone keeps the usual step
  await using({}, async f => {
    await fs.mkdir(f.data, { recursive: true });
    await fs.writeFile(path.join(f.data, "desktop-app.json"),
                       JSON.stringify({ engine: "electron", bundle: path.join(f.dir, "gone", "Facilitator.app") }));
    const { code, text } = await f.piped();
    assert.equal(code, 0, text);
    assert.ok(text.includes(CLOSING), text);
  });
});

test("--dev without node stops with the reason before the environment is made", async () => {
  await using({}, async f => {
    const { code, text } = await f.piped(["--dev"]);
    assert.equal(code, 1, text);
    assert.match(text, /⚠ --dev needs the pinned Node and its npm, and the pinned Node could not be had \([^\n]+\)\.\n  Check the network, then run \.\/install\.sh --dev again\.\n/, text);
    assert.equal(await f.has(path.join(f.data, ".venv")), false);
    assert.equal(await f.has(path.join(f.app, "tests", "node_modules")), false);
    assert.ok(!text.includes("Facilitator is ready"), text);
  });
});

// the Facilitator app runs this script in its own window with FACILITATOR_INSTALL_FROM_APP=1,
// on the Python it carries: data/.venv is already there, made by the app. these tests make
// that environment from the sandbox's good python, as the app's board folder holds it
// in the app a question's "(y / n)" is kept whole with no-break spaces
const kept = (prompt: string) => prompt.replace("(y / n)", "(y\u00a0/\u00a0n)");
const PHONE_APP = kept(PHONE);
const USE_CLAUDE_APP = kept(USE_CLAUDE);
const USE_CODEX_APP = kept(USE_CODEX);
const asked = (claude: string, codex: string): InstallerSandboxStep[] => [[USE_CLAUDE_APP, claude], [USE_CODEX_APP, codex]];
async function inApp(f: InstallerSandbox) {
  const python = path.join(f.data, ".venv", "bin", "python3");
  await fs.mkdir(path.dirname(python), { recursive: true });
  const real = process.env.FACILITATOR_TEST_PYTHON || execFileSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
  await fs.writeFile(python, `#!/bin/sh\nexec "${real}" "$@"\n`, { mode: 0o755 });
  await fs.writeFile(path.join(f.repo, "program.json"), JSON.stringify({ layout: "app" }));
  (f.env as Record<string, string>).FACILITATOR_INSTALL_FROM_APP = "1";
}
// the box's run: both questions answered, then the phone client's no
const inBox = (f: InstallerSandbox, claude = "y", codex = "n") =>
  f.terminal([...asked(claude, codex), [PHONE_APP, "n"]], [], { answers: "" });

// a folder shaped like a cloned Facilitator: its command and skill, its cards, and when dev is
// set the record a developer install has (desktop-app.json naming a node and an npm)
async function clone(at: string, { dev = false } = {}) {
  await fs.mkdir(path.join(at, "data"), { recursive: true });
  await fs.writeFile(path.join(at, "data", "state.json"), JSON.stringify({ cards: [] }));
  if (dev) await fs.writeFile(path.join(at, "data", "desktop-app.json"), JSON.stringify({ node: "/usr/bin/node", npm: "/usr/bin/npm" }));
  await fs.mkdir(path.join(at, ".agents", "skills", "facilitator"), { recursive: true });
  await fs.writeFile(path.join(at, ".agents", "skills", "facilitator", "SKILL.md"), "# skill\n");
  await fs.writeFile(path.join(at, "facilitator-command"), "#!/bin/sh\n", { mode: 0o755 });
  await fs.writeFile(path.join(at, "facilitator"), "print('stopped')\n");   // the folder's own stop
}
// the command link and both skill hosts' links, each leading into folder
async function linksInto(f: InstallerSandbox, folder: string) {
  const links = {
    command: path.join(f.home, ".local", "share", "facilitator", "bin", "facilitator"),
    agents: path.join(f.home, ".agents", "skills", "facilitator"),
    claude: path.join(f.home, ".claude", "skills", "facilitator"),
  };
  for (const [name, link] of Object.entries(links)) {
    await fs.mkdir(path.dirname(link), { recursive: true });
    await fs.symlink(name === "command" ? path.join(folder, "facilitator-command") : path.join(folder, ".agents", "skills", "facilitator"), link);
  }
  return links;
}
const count = (text: string, part: string) => text.split(part).length - 1;

test("in the app: no banner, the box begins with the two paragraphs, step 2 says the Python is inside the app", async () => {
  await using({ uv: "absent", python: "missing" }, async f => {
    await inApp(f);
    const { code, text, unsent } = await inBox(f);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    // each paragraph is one line, which the app's window breaks by word at the width of its box
    assert.ok(text.startsWith("Facilitator is an opinionated and minimalist interface for interacting with Claude Code or Codex.\n\n"
      + "Facilitator's UI is designed to help you ship more by atomizing your builds and orchestrating several subagents.\n\n1. Your plan\n"), text);
    assert.doesNotMatch(text, /█|installer\n|uv |Next steps/);
    assert.ok(text.includes("2. Python\n─────────\n\nSetup installs what Facilitator needs when it is missing.\n\n"
      + "✓ Python 3.14 is inside the app.\n"), text);
    assert.ok(text.includes("✓ Facilitator's copy of Claude Code is ready.\n\n3. Mobile app\n"), text);
    assert.ok(text.endsWith("✦ Facilitator is ready!\n\nStarting the board\n"), text);
    assert.deepEqual((await f.calls()).filter(line => /^uv|^curl|^python3/.test(line)), [], "no uv or Python was fetched");
    for (const name of ["run.config.json", "seed.json"]) assert.equal(await f.has(path.join(f.data, name)), true, name);
  });
});

test("in the app, the two questions are read from the keys the box passes on, with the (y / n) kept whole", async () => {
  for (const [keys, answers, call] of [
    [["y", "n"], "yn", "agents --claude y --codex n"],
    [["n", "y"], "ny", "agents --claude n --codex y"],
    [["xq Y", "7N"], "yn", "agents --claude y --codex n"],
  ] as [[string, string], string, string][]) {
    await using({}, async f => {
      await inApp(f);
      const { code, text, unsent } = await inBox(f, ...keys);
      assert.equal(code, 0, `${keys}: ${text}`);
      assert.deepEqual(unsent, []);
      assert.ok(text.includes(INTRO + `${USE_CLAUDE_APP}${answers[0]}\n${USE_CODEX_APP}${answers[1]}\n\n`), text);
      assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")), [call]);
    });
  }
});

// in the app, a person who has neither plan: the line names the window's Check again, and the
// plan pages follow it, each shown without its https:// so it fits one line of the box, and
// each a link (OSC 8) to the whole address, which the box opens in the browser
const link = (url: string) => `\x1b]8;;${url}\x07${url.replace(/^https:\/\//, "")}\x1b]8;;\x07`;
const NEEDS_APP = "⚠ Facilitator needs a paid Claude plan or a ChatGPT plan. Press Check again once you have one.\n\n"
  + `Claude plans: ${link("https://claude.com/pricing")}\n`
  + `ChatGPT plans: ${link("https://chatgpt.com/pricing")}\n\n`;

test("in the app, no to both stops with the line that says a plan is needed, the two plan pages and status 3, which the window answers with Check again; the next run asks both again", async () => {
  await using({}, async f => {
    await inApp(f);
    const { code, text } = await f.terminal(asked("n", "n"), [], { answers: "" });
    assert.equal(code, 3, text);
    assert.ok(text.endsWith(`${USE_CLAUDE_APP}n\n${USE_CODEX_APP}n\n\n${NEEDS_APP}`), JSON.stringify(text));
    assert.doesNotMatch(text, /2\. Python|install\.sh|Run setup again|terminal|docs\/en\/setup|codex\/cli/i);
    assert.deepEqual(await f.calls(), [], "nothing was run or downloaded");
    assert.equal(await f.has(path.join(f.data, "run.config.json")), false, "nothing was made");
    // Check again runs the script again from its start: both questions, then it goes through
    const again = await inBox(f, "n", "y");
    assert.equal(again.code, 0, again.text);
    assert.ok(again.text.includes(`${USE_CLAUDE_APP}n\n${USE_CODEX_APP}y\n`), again.text);
    assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")), ["agents --claude n --codex y"]);
  });
});

test("in the app, a yes whose agent is not signed in goes on through the phone step and the command step and ends at 4. Signing in with status 4; outside the app it stays status 1", async () => {
  await using({ download: "unsigned" }, async f => {
    await inApp(f);
    const { code, text, unsent } = await inBox(f, "y", "n");
    assert.equal(code, 4, text);
    assert.deepEqual(unsent, []);
    // the download came first, the other steps ran, and the last step is the sign-in
    assert.ok(text.includes("✓ Facilitator's copy of Claude Code is ready.\n\n3. Mobile app\n"), text);
    assert.ok(text.includes("✓ facilitator command and agent skill installed\n"), text);
    assert.ok(text.endsWith("\n4. Signing in\n─────────────\n\nSign in so Facilitator can start your agents.\n"), JSON.stringify(text));
    assert.doesNotMatch(text, /Check again|⚠|Facilitator is ready|Starting the board/);
    assert.deepEqual((await f.calls()).filter(line => line.startsWith("agents ")), ["agents --claude y --codex n"]);
  });
  // a person signed in to everything gets the ready lines and status 0, as before
  await using({}, async f => {
    await inApp(f);
    const { code, text } = await inBox(f, "y", "y");
    assert.equal(code, 0, text);
    assert.doesNotMatch(text, /Signing in/);
    assert.ok(text.endsWith("✦ Facilitator is ready!\n\nStarting the board\n"), text);
  });
  await using({ download: "unsigned" }, async f => {
    const { code } = await f.piped();
    assert.equal(code, 1);
  });
});

test("in the app, a download of our copies that cannot finish exits 1, which the window answers with Try again", async () => {
  await using({ download: "fails" }, async f => {
    await inApp(f);
    const { code, text } = await f.terminal(asked("y", "n"), [], { answers: "" });
    assert.equal(code, 1, text);
    assert.ok(text.includes("⚠ Facilitator's copy of Claude Code could not be downloaded: the server said 404.\n"), text);
  });
});

// the Python the app carries, as a real one (not a venv's link), for the remake
function appPython(): string {
  const real = process.env.FACILITATOR_TEST_PYTHON || "python3";
  return execFileSync(real, ["-c", "import sys; print(sys._base_executable)"], { encoding: "utf8" }).trim();
}

test("in the app, a missing data/.venv is made again from the app's Python and the install goes on with no line about it", async () => {
  await using({ uv: "absent", python: "missing" }, async f => {
    await inApp(f);
    await fs.rm(path.join(f.data, ".venv"), { recursive: true, force: true });
    (f.env as Record<string, string>).FACILITATOR_APP_PYTHON = appPython();
    const { code, text, unsent } = await inBox(f);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assert.equal(await f.has(path.join(f.data, ".venv", "pyvenv.cfg")), true, "the environment was not made again");
    assert.ok(text.includes("✓ Python 3.14 is inside the app.\n"), text);
    assert.doesNotMatch(text, /could not set up|not found|venv|environment|Quit Facilitator/i);
    assert.ok(text.endsWith("✦ Facilitator is ready!\n\nStarting the board\n"), text);
  });
});

test("in the app, a remake that fails stops with the Python line and its reason, status 1 for Try again", async () => {
  await using({}, async f => {
    await inApp(f);
    await fs.rm(path.join(f.data, ".venv"), { recursive: true, force: true });
    const broken = path.join(f.home, "broken-python");
    await fs.writeFile(broken, "#!/bin/sh\necho 'Error: no ensurepip (fake)' >&2\nexit 1\n", { mode: 0o755 });
    (f.env as Record<string, string>).FACILITATOR_APP_PYTHON = broken;
    const { code, text } = await f.terminal(asked("y", "n"), [], { answers: "" });
    assert.equal(code, 1, text);
    assert.ok(text.includes("⚠ Facilitator could not set up the board's Python.\n  Error: no ensurepip (fake)\n"), text);
    assert.doesNotMatch(text, /2\. Python|3\. Mobile app|Quit Facilitator|inside the app was not found/);
  });
});

test("in the app, a remake that fails without saying why stops with the plain reason and the raw line in a code block", async () => {
  await using({}, async f => {
    await inApp(f);
    await fs.rm(path.join(f.data, ".venv"), { recursive: true, force: true });
    const silent = path.join(f.home, "silent-python");
    await fs.writeFile(silent, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    (f.env as Record<string, string>).FACILITATOR_APP_PYTHON = silent;
    const { code, text } = await f.terminal(asked("y", "n"), [], { answers: "", color: true });
    assert.equal(code, 1, text);
    // the raw line on the paper colour, a space at each end, under the reason
    assert.ok(text.includes("⚠ Could not set up the board's Python.\n  \x1b[48;2;245;244;241m python3 -m venv ended with 1. \x1b[0m\n"), JSON.stringify(text));
    assert.doesNotMatch(text, /Facilitator could not set up|2\. Python/);
  });
});

test("in the app, a stop's line says to press Try again; on the terminal it says to run ./install.sh again", async () => {
  for (const app of [true, false]) {
    await using({}, async f => {
      const bin = path.join(f.home, ".local/share/facilitator/bin/facilitator");
      await fs.mkdir(path.dirname(bin), { recursive: true });
      await fs.writeFile(bin, "something else\n");
      if (app) await inApp(f);
      const { code, text } = app ? await f.terminal(asked("y", "n"), [], { answers: "" }) : await f.piped();
      assert.equal(code, 1, text);
      assert.ok(text.includes(`⚠ The facilitator command could not be set up: a file already exists at ${bin}.\n\n`
        + (app ? "Move or remove that file, then press Try again. Nothing was changed.\n"
               : "Move or remove that file, then run ./install.sh again. Nothing was changed.\n")), text);
      if (app) assert.doesNotMatch(text, /install\.sh/);
    });
  }
});

test("in the app, a missing venv and no Python from the app stops with the same line and the reason in a code block", async () => {
  await using({}, async f => {
    await inApp(f);
    await fs.rm(path.join(f.data, ".venv"), { recursive: true, force: true });
    const { code, text } = await f.terminal(asked("y", "n"), [], { answers: "", color: true });
    assert.equal(code, 1, text);
    assert.ok(text.includes("⚠ Facilitator could not set up the board's Python.\n"
      + "  \x1b[48;2;245;244;241m The app did not say where its Python is. \x1b[0m\n"), JSON.stringify(text));
  });
  // the app names a Python that is not there
  await using({}, async f => {
    await inApp(f);
    await fs.rm(path.join(f.data, ".venv"), { recursive: true, force: true });
    const gone = path.join(f.home, "no-such-python");
    (f.env as Record<string, string>).FACILITATOR_APP_PYTHON = gone;
    const { code, text } = await f.terminal(asked("y", "n"), [], { answers: "", color: true });
    assert.equal(code, 1, text);
    assert.ok(text.includes("⚠ Facilitator could not set up the board's Python.\n"
      + `  \x1b[48;2;245;244;241m ${gone} is not there. \x1b[0m\n`), JSON.stringify(text));
  });
});

test("the app-mode switch is not in the help text", async () => {
  await using({}, async f => {
    const { text } = await f.piped(["--help"]);
    assert.doesNotMatch(text, /FROM_APP|from-app/);
  });
});

// a person who already has a board, in an older cloned Facilitator this Mac's links lead to,
// gets the same box: the two paragraphs, then the steps that move that board into the app in
// place of the setup's own, each shown as it runs, and the run ends with the board starting
const APP_ABOUT = "Facilitator is an opinionated and minimalist interface for interacting with Claude Code or Codex.\n\n"
  + "Facilitator's UI is designed to help you ship more by atomizing your builds and orchestrating several subagents.\n";
const rule = (title: string) => `\n${title}\n${"─".repeat(title.length)}\n\n`;
const MOVED = "\n✦ Your cards and settings are now in the Facilitator app!\n\nStarting the board\n";
// the box's run when it moves a board: there is nothing to answer
const moving = (f: InstallerSandbox) => f.terminal([], [], { answers: "" });

test("in the app, a board set up earlier is moved in with the move's steps in place of the setup's, then the board starts", async () => {
  await using({}, async f => {
    await inApp(f);
    const old = path.join(f.dir, "old");
    await clone(old);
    await fs.writeFile(path.join(old, "data", "run.config.json"), JSON.stringify({ port: 8123 }));
    await fs.mkdir(path.join(old, "data", "uploads", "m1"), { recursive: true });
    await fs.writeFile(path.join(old, "data", "uploads", "m1", "photo.png"), "png bytes");
    const size = (await Promise.all(["state.json", "run.config.json", "uploads/m1/photo.png"]
      .map(rel => fs.stat(path.join(old, "data", rel))))).reduce((sum, stat) => sum + stat.size, 0);
    const links = await linksInto(f, old);
    const { code, text, unsent } = await moving(f);
    assert.equal(code, 0, text);
    assert.deepEqual(unsent, []);
    assert.equal(text, APP_ABOUT
      + rule("1. Finding your board")
      + "You already have a Facilitator board on this Mac. Setup moves it into the app.\n\n"
      + `✓ Found your board in ${old}.\n`
      + rule("2. Stopping your board")
      + "✓ Your board is stopped.\n"
      + rule("3. Copying your cards and settings")
      + `✓ Copied 3 files (${size} bytes) and checked each one.\n`
      + "✓ Put them in the app's board folder and checked each one again.\n"
      + rule("4. Command and skill")
      + "✓ The facilitator command in your terminal now opens the app's board.\n"
      + "✓ Your agents now use the Facilitator skill from the app.\n"
      + MOVED);
    // none of the setup's steps ran: no question, no download, no Python step
    assert.doesNotMatch(text, /Your plan|\(y.\/.n\)|Python|Mobile app|Facilitator is ready/);
    assert.deepEqual(await f.calls(), [], "nothing was run or downloaded");
    // the board is in the app, with the setup's marker the move wrote, naming where it came from
    assert.equal(await fs.readFile(path.join(f.data, "state.json"), "utf8"), JSON.stringify({ cards: [] }));
    assert.equal(await fs.readFile(path.join(f.data, "uploads", "m1", "photo.png"), "utf8"), "png bytes");
    assert.equal(JSON.parse(await fs.readFile(path.join(f.data, ".facilitator-app-setup.json"), "utf8")).moved_from, old);
    assert.equal(await f.has(path.join(f.data, ".moved-from.json")), true);
    assert.equal(await f.has(path.join(old, "data", ".moved-to-app.json")), true);
    assert.equal(await fs.readFile(path.join(old, "data", "state.json"), "utf8"), JSON.stringify({ cards: [] }), "the old folder keeps its cards");
    assert.equal(await fs.readlink(links.command), path.join(f.repo, "facilitator-command"));
    for (const name of ["agents", "claude"] as const) assert.equal(await fs.readlink(links[name]), path.join(f.repo, ".agents", "skills", "facilitator"), name);
  });
});

test("in the app, a move step that cannot finish stops with its reason and status 1, which the window answers with Try again; the next run looks and moves again", async () => {
  await using({}, async f => {
    await inApp(f);
    const old = path.join(f.dir, "old");
    await clone(old);
    await linksInto(f, old);
    await fs.writeFile(path.join(old, "facilitator"), "import sys\nsys.exit('the old board would not stop')\n");
    const stopped = await moving(f);
    assert.equal(stopped.code, 1, stopped.text);
    assert.ok(stopped.text.endsWith(`✓ Found your board in ${old}.\n` + rule("2. Stopping your board")
      + `⚠ The old board in ${old} could not be stopped: the old board would not stop\n`), stopped.text);
    assert.doesNotMatch(stopped.text, /3\. Copying|Your plan|Starting the board/);
    for (const file of ["state.json", ".facilitator-app-setup.json", ".moved-from.json"]) assert.equal(await f.has(path.join(f.data, file)), false, file);
    assert.equal(await f.has(path.join(old, "data", ".moved-to-app.json")), false);
    // Try again runs the script again from its start: the look finds the board again and moves it
    await fs.writeFile(path.join(old, "facilitator"), "print('stopped')\n");
    const again = await moving(f);
    assert.equal(again.code, 0, again.text);
    assert.ok(again.text.startsWith(APP_ABOUT + rule("1. Finding your board")), again.text);
    assert.ok(again.text.endsWith(MOVED), again.text);
    assert.equal(await f.has(path.join(f.data, ".facilitator-app-setup.json")), true);
  });
});

test("in the app, a refused move is shown under the step that found the board, and a look that fails stops before any step", async () => {
  await using({}, async f => {
    await inApp(f);
    const old = path.join(f.dir, "old");
    await clone(old);
    await linksInto(f, old);
    // the app's board already holds cards: the move will not go on, and the old board is not stopped
    await fs.writeFile(path.join(f.data, "state.json"), "{}");
    const refused = await moving(f);
    assert.equal(refused.code, 1, refused.text);
    assert.ok(refused.text.endsWith(`✓ Found your board in ${old}.\n\n`
      + `⚠ This board already holds cards (${path.join(f.data, "state.json")}), so ${old} was not moved.\n`), refused.text);
    assert.doesNotMatch(refused.text, /2\. Stopping/);
  });
  await using({}, async f => {
    await inApp(f);
    // the look itself fails (here: the folder is not laid out as the app's): the stop, then its
    // own line under it in a code block
    await fs.writeFile(path.join(f.repo, "program.json"), JSON.stringify({ layout: "clone" }));
    const failed = await f.terminal([], [], { answers: "", color: true });
    assert.equal(failed.code, 1, failed.text);
    assert.ok(failed.text.endsWith("\n⚠ Facilitator could not look for a board you set up before.\n"
      + "  \x1b[48;2;245;244;241m facilitator _old-board runs only in the Facilitator app's board folder. \x1b[0m\n"), JSON.stringify(failed.text));
    assert.equal(count(failed.text, "_old-board runs only"), 1, failed.text);
    assert.doesNotMatch(failed.text, /1\. /);
  });
});

test("in the app, a developer install's command and skill links are kept, on both skill hosts, with one line for each", async () => {
  await using({}, async f => {
    await inApp(f);
    const dev = path.join(f.dir, "dev");
    await clone(dev, { dev: true });
    const links = await linksInto(f, dev);
    const { code, text } = await inBox(f);
    assert.equal(code, 0, text);
    const command = `⊘ The facilitator command in your terminal still opens your other Facilitator copy in ${dev}. This app left it as it was.\n`;
    const skill = `⊘ Your agents still use the Facilitator skill from your other copy in ${dev}. This app left it as it was.\n`;
    assert.equal(count(text, command), 1, text);
    assert.equal(count(text, skill), 1, text);
    assert.doesNotMatch(text, /Move or remove that file|already exists|which leads to another Facilitator folder/);
    assert.equal(await fs.readlink(links.command), path.join(dev, "facilitator-command"), "the command link is left alone");
    for (const name of ["agents", "claude"] as const) assert.equal(await fs.readlink(links[name]), path.join(dev, ".agents", "skills", "facilitator"), name);
    assert.ok(text.endsWith("Starting the board\n"), text);
  });
});

test("in the app, links into a deleted clone are pointed at the app and recorded as this install's own", async () => {
  await using({}, async f => {
    await inApp(f);
    const links = await linksInto(f, path.join(f.dir, "deleted"));
    const { code, text } = await inBox(f);
    assert.equal(code, 0, text);
    assert.doesNotMatch(text, /This app left it as it was|already exists/);
    assert.equal(await fs.readlink(links.command), path.join(f.repo, "facilitator-command"));
    const skill = path.join(f.repo, ".agents", "skills", "facilitator");
    const record = JSON.parse(await fs.readFile(path.join(f.data, ".facilitator-skills.json"), "utf8"));
    for (const name of ["agents", "claude"] as const) {
      assert.equal(await fs.readlink(links[name]), skill, name);
      assert.equal(record.links[links[name]].target, skill, name);
    }
  });
});

test("in the app, a file that is not Facilitator's on the command's name still stops the setup", async () => {
  await using({}, async f => {
    await inApp(f);
    const link = path.join(f.home, ".local", "share", "facilitator", "bin", "facilitator");
    await fs.mkdir(path.dirname(link), { recursive: true });
    await fs.writeFile(link, "something else\n");
    const { code, text } = await f.terminal(asked("y", "n"), [], { answers: "" });
    assert.equal(code, 1, text);
    assert.ok(text.includes("a file already exists at"), text);
    assert.equal(await fs.readFile(link, "utf8"), "something else\n");
  });
});
