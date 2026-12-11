// A throwaway home and a throwaway copy of the checkout for running ./install.sh,
// with fake mdfind, open, uv and brew on PATH, and a stand-in for the operator's
// download of Facilitator's own agent copies (no claude or codex exists here, and
// nothing is fetched). PATH holds the
// fakes, then /usr/bin and /bin only, so no real Chrome lookup, uv, brew, node or
// download can be reached. Every fake that is called writes a line to calls.log.
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs/promises") = require("node:fs/promises");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const exec = promisify(execFile);
const root = path.resolve(__dirname, "..");
// the copy is laid out as the repository is: these in app/, and install.sh,
// the facilitator launcher and .agents/ at the copy's top (TOP_COPIED)
const COPIED = ["facilitator", "shell_integration.py", "installer-lib.sh", "bridge_auth.py", "requirements.txt",
  "run.config.example.json", "seed.example.json", "data_folder.py", "mac_tools.py", "app_move.py"];
const TOP_COPIED = ["install.sh", "uninstall.sh", "facilitator", "facilitator-command"];

// answers questions on a pseudo terminal: each step is [text to wait for, keys to send]
const DRIVER = `import json, os, pty, re, select, signal, sys, time
job = json.loads(sys.argv[1])
pid, fd = pty.fork()
if pid == 0:
    os.chdir(job["cwd"])
    os.execvpe(job["argv"][0], job["argv"], job["env"])
seen, consumed, pending = b"", 0, list(job["steps"])
deadline = time.time() + 90
while True:
    if time.time() > deadline:
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)
        print(json.dumps({"code": -9, "text": seen.decode("utf-8", "replace"), "unsent": pending}))
        sys.exit(0)
    ready, _, _ = select.select([fd], [], [], 0.2)
    if not ready:
        continue
    try:
        data = os.read(fd, 65536)
    except OSError:
        break
    if not data:
        break
    seen += data
    if pending and pending[0][0].encode() in seen[consumed:]:
        consumed = len(seen)
        time.sleep(0.3)
        os.write(fd, pending.pop(0)[1].encode())
code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
text = seen.decode("utf-8", "replace").replace("\\r\\n", "\\n")
if not job.get("color"):
    text = re.sub(r"\\x1b\\[[0-9;?]*[A-Za-z]", "", text)
print(json.dumps({"code": code, "text": text, "unsent": pending}))
`;

let goodPython;
async function pythonPath() {
  goodPython ||= process.env.FACILITATOR_TEST_PYTHON
    || (await exec("python3", ["-c", "import sys; print(sys.executable)"])).stdout.trim();
  return goodPython;
}

async function script(file: string, text: string) {
  await fs.writeFile(file, text);
  await fs.chmod(file, 0o755);
}

// download: what the stand-in for the operator's agent download does when setup
// calls it: "ready" (each agent answered y is made ready), "fails" (the first
// one cannot be downloaded) or "unsigned" (each agent answered y is downloaded, and the
// first of them is not signed in: its line in Terminal, none in the app, status 3) or
// "counts" (as ready, and where setup's installer asks for the count of a download, with
// FACILITATOR_DOWNLOAD_LINES, a line of how much has come down for each of two counts).
// Its calls are written down as "agents --claude y --codex n". mdfind and open are
// stand-ins that only write each call down, so nothing real is looked up or
// opened. python: "system" (a good
// python3), "missing" (python3 fails), "old" (python3 fails the version
// check) or "apple" (python3 is the /usr/bin/python3 macOS ships, which has no
// scrypt).
// uv: "present", "curl" (a fake curl hands
// back an installer that puts it in the home folder), "curl-tampered" (the
// same, but what it hands back is not what the checkout expects), "curl-fails"
// (the installer it hands back prints a line and exits with an error),
// "curl-empty" (the download comes back empty, and curl says nothing) or "absent". The fake's
// venv writes a pyvenv.cfg naming venvPython, and a .venv/bin/python3 that
// hands over to the real python, so what runs on .venv really runs. It says
// it is uvVersion when asked. node: true puts a fake node and a fake npm on
// PATH; npm ci makes app/tests/node_modules/puppeteer-core at the pinned
// version. The copy's .venv, config and records land in repo/data.
// hang: "sync" makes the fake uv's package sync run for a minute, and "python"
// does the same for its Python install, so a test can press Ctrl+C in the
// middle of either. fail: "python" makes the fake uv's Python install print
// a few lines and then exit with an error. brew: true puts a fake Homebrew on
// PATH that would install uv, so a test can show it is never asked.
async function sandbox({ download = "ready", python = "system", uv = "present",
  venvPython = "3.14.10", uvVersion = "0.13.7", pathUv = "", node = false, hang = "", fail = "", brew = false }: InstallerSandboxOptions = {}): Promise<InstallerSandbox> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "facilitator-installer-")));
  const home = path.join(dir, "home");
  const repo = path.join(dir, "repo");
  const app = path.join(repo, "app");
  const data = path.join(repo, "data");
  const tools = path.join(dir, "tools");
  const log = path.join(dir, "calls.log");
  for (const folder of [home, repo, app, tools]) await fs.mkdir(folder);
  await fs.writeFile(log, "");
  for (const file of COPIED) await fs.copyFile(path.join(root, file), path.join(app, file));
  for (const file of TOP_COPIED) await fs.copyFile(path.join(root, "..", file), path.join(repo, file));
  await fs.chmod(path.join(repo, "install.sh"), 0o755);
  await fs.cp(path.join(root, "..", ".agents"), path.join(repo, ".agents"), { recursive: true });
  await fs.mkdir(path.join(app, "tests"));
  for (const name of ["package.json", "package-lock.json"]) {
    await fs.copyFile(path.join(root, "tests", name), path.join(app, "tests", name));
  }

  // the program's own download code and its pin, as a downloaded program holds them
  await fs.mkdir(path.join(app, "agent_operator"));
  for (const file of ["fetch.py", "node.json"]) await fs.copyFile(path.join(root, "agent_operator", file), path.join(app, "agent_operator", file));
  if (node) {
    // the pinned Node as install_node leaves it in data/build-node, with a node and npm that
    // write down what they were asked: no node on PATH is ever the one run, and nothing is downloaded
    const pin = JSON.parse(await fs.readFile(path.join(app, "agent_operator", "node.json"), "utf8"));
    const machine = `${process.platform === "darwin" ? "darwin" : "linux"}-${process.arch}`;
    const pinned = path.join(repo, "data", "build-node", pin.version, "node", `v${pin.version}`);
    await fs.mkdir(path.join(pinned, "bin"), { recursive: true });
    await fs.writeFile(path.join(pinned, "installed-node.sha256"), pin.sha256[machine] + "\n");
    await script(path.join(pinned, "bin", "node"), "#!/bin/sh\nexit 0\n");
    await script(path.join(pinned, "bin", "npm"), `#!/bin/sh
echo "npm $*" >> "${log}"
echo "npm ran in $PWD" >> "${log}"
if [ "$1" = ci ]; then
  mkdir -p node_modules/puppeteer-core
  pinned="$(sed -n 's/.*"puppeteer-core": *"\\([^"]*\\)".*/\\1/p' package.json)"
  printf '{"name":"puppeteer-core","version":"%s"}' "$pinned" > node_modules/puppeteer-core/package.json
fi
`);
    // a node and npm on PATH that must never run
    for (const name of ["node", "npm"]) await script(path.join(tools, name), `#!/bin/sh\necho "${name} on PATH ran" >> "${log}"\nexit 97\n`);
  }

  await fs.writeFile(path.join(app, "agent_operator", "agent_operator.py"), `import os, sys, time
with open(${JSON.stringify(log)}, "a") as calls:
    calls.write(" ".join(sys.argv[1:sys.argv.index("--folder")]) + "\\n")
words = dict(zip(sys.argv[2::2], sys.argv[3::2]))
mode = ${JSON.stringify(download)}
names = {"--claude": "Claude Code", "--codex": "Codex"}
for word, name in names.items():
    if words[word] != "y":
        continue
    print("Downloading Facilitator's copy of " + name, flush=True)
    if mode == "counts" and os.environ.get("FACILITATOR_DOWNLOAD_LINES") == "1":
        for count in ("0 of 188 MB", "45 of 188 MB"):
            print("Downloading Facilitator's copy of " + name + ": " + count, flush=True)
            time.sleep(0.5)
    if mode == "fails":
        print("\\N{WARNING SIGN} Facilitator's copy of " + name + " could not be downloaded: the server said 404.")
        sys.exit(1)
    print("Facilitator's copy of " + name + " is ready.")
if mode == "unsigned":
    # as the real one, after the downloads: in Terminal its line, in the app's setup window
    # nothing, which the app answers by signing the person in itself
    if os.environ.get("FACILITATOR_INSTALL_FROM_APP") != "1":
        print("\\N{WARNING SIGN} " + [n for w, n in names.items() if words[w] == "y"][0]
              + " is not signed in on this machine. Sign in to it, then run setup again.")
    sys.exit(3)
`);
  await script(path.join(tools, "mdfind"), `#!/bin/sh\necho "mdfind $*" >> "${log}"\nexit 0\n`);
  await script(path.join(tools, "open"), `#!/bin/sh\necho "open $*" >> "${log}"\necho 'Unable to find application' >&2\nexit 1\n`);

  const real = await pythonPath();
  const wrappers = {
    system: `#!/bin/sh\nexec "${real}" "$@"\n`,
    missing: `#!/bin/sh\necho "python3 $*" >> "${log}"\nexit 1\n`,
    old: `#!/bin/sh\ncase "$*" in *version_info*) echo "python3 too old" >> "${log}"; exit 1;; esac\nexec "${real}" "$@"\n`,
    apple: `#!/bin/sh\necho "apple python3 $1" >> "${log}"\nexec /usr/bin/python3 "$@"\n`,
  };
  await script(path.join(tools, "python3"), wrappers[python]);

  const syncStep = hang === "sync" ? 'echo "syncing (fake uv)"; sleep 60' : ":";
  const pythonStep = hang === "python" ? 'echo "installing Python (fake uv)"; sleep 60'
    : fail === "python" ? 'echo "Downloading cpython (fake uv)"; echo "error: could not fetch Python (fake uv)" >&2; exit 1'
    : `echo "Installed Python ${venvPython} (fake uv)"`;
  const fakeUv = `#!/bin/sh
echo "uv $*" >> "${log}"
case "$1" in
  --version) echo "uv ${uvVersion} (fake)" ;;
  pip) ${syncStep} ;;
  venv)
    mkdir -p .venv/bin
    printf 'home = /fake\\nversion_info = ${venvPython}\\n' > .venv/pyvenv.cfg
    printf '#!/bin/sh\\nexec "%s" "$@"\\n' "${real}" > .venv/bin/python3
    cp .venv/bin/python3 .venv/bin/python
    chmod +x .venv/bin/python .venv/bin/python3 ;;
  python)
    case "$2" in
      install) ${pythonStep} ;;  # stdout keeps a piped run's text in order
      find) echo "${real}" ;;
    esac ;;
esac
`;
  if (uv === "present") await script(path.join(tools, "uv"), fakeUv);
  if (pathUv) {
    await script(path.join(tools, "uv"), fakeUv.replace(`echo "uv $*" >> "${log}"`, `echo "path-uv $*" >> "${log}"`)
      .replace(`echo "uv ${uvVersion} (fake)"`, `echo "uv ${pathUv} (Homebrew, fake)"`));
  }
  if (brew) {
    const target = path.join(home, ".local", "bin", "uv");
    await script(path.join(tools, "brew"), `#!/bin/sh
echo "brew $*" >> "${log}"
mkdir -p "${path.dirname(target)}"
cat > "${target}" <<'FAKE'
${fakeUv}FAKE
chmod +x "${target}"
`);
  }

  if (uv === "curl" || uv === "curl-tampered" || uv === "curl-fails" || uv === "curl-empty") {
    // the installer the fake curl hands back, and the fingerprint this copy of
    // the checkout is made to expect for it: "curl-tampered" serves something
    // else under that fingerprint, and "curl-fails" serves an installer that
    // prints its lines and then stops with an error. Like the real one it
    // prints progress lines of its own. The installer's own check is probed too.
    const installer = uv === "curl-fails" ? `echo "installing to $HOME/.local/bin"
echo "the fake uv installer could not write uv" >&2
exit 1
` : `echo "uv installer ran with UV_NO_MODIFY_PATH=$UV_NO_MODIFY_PATH" >> "${log}"
echo "downloading uv 0.13.8 (fake installer)"
echo "installing to $HOME/.local/bin"
printf x > "$HOME/probe.txt"
echo "uv installer checks with $(sha256sum -b "$HOME/probe.txt" | awk '{printf $1}')" >> "${log}"
mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/uv" <<'FAKE'
${fakeUv}FAKE
chmod +x "$HOME/.local/bin/uv"
`;
    const served = uv === "curl-tampered" ? `echo "a changed uv installer ran" >> "${log}"\n`
      : uv === "curl-empty" ? "" : installer;
    await fs.writeFile(path.join(dir, "served-installer.sh"), served);
    await script(path.join(tools, "curl"), `#!/bin/sh
echo "curl $*" >> "${log}"
out=''
while [ "$#" -gt 0 ]; do
  if [ "$1" = -o ]; then out="$2"; shift; fi
  shift
done
if [ -n "$out" ]; then cat "${path.join(dir, "served-installer.sh")}" > "$out"; else cat "${path.join(dir, "served-installer.sh")}"; fi
`);
    const sum = crypto.createHash("sha256").update(installer).digest("hex");
    for (const [file, line, pin] of [
      [path.join("app", "facilitator"), /^UV_INSTALL_SHA256 = "[0-9a-f]{64}"$/m, `UV_INSTALL_SHA256 = "${sum}"`],
      ["install.sh", /^UV_INSTALL_SHA256='[0-9a-f]{64}'$/m, `UV_INSTALL_SHA256='${sum}'`],
    ] satisfies [string, RegExp, string][]) {
      const text = await fs.readFile(path.join(repo, file), "utf8");
      if (line.test(text)) await fs.writeFile(path.join(repo, file), text.replace(line, pin));
    }
  }

  const env = { HOME: home, SHELL: "/bin/zsh", TERM: "xterm-256color", LANG: "en_US.UTF-8",
    PATH: `${tools}:/usr/bin:/bin`,
    // a Node download goes nowhere: with no pinned Node in place it fails at once
    FACILITATOR_NODE_BASE: "http://127.0.0.1:9/dist/" };
  const calls = async () => (await fs.readFile(log, "utf8")).split("\n").filter(Boolean);
  return {
    dir, home, repo, app, data, tools, env, calls,
    clean: () => fs.rm(dir, { recursive: true, force: true }),
    has: file => fs.access(file).then(() => true, () => false),
    // no terminal: stdin and stdout are pipes
    // answers are the keys read for the two agent questions ("yn": uses Claude
    // Code, not Codex); input replaces everything read from standard input
    async piped(args = [], { answers = "yn", input = answers }: { answers?: string; input?: string } = {}) {
      const child = exec("bash", [path.join(repo, "install.sh"), ...args], { cwd: repo, env });
      child.child.stdin?.end(input);
      return child.then(
        ({ stdout, stderr }) => ({ code: 0, text: stdout + stderr }),
        error => ({ code: error.code, text: error.stdout + error.stderr }));
    },
    // a terminal: steps are [text to wait for, keys to send]; colour codes are
    // stripped from the text unless color is set
    // answers are the keys sent to the two agent questions first ("yn"); an empty
    // string sends none, for a test that answers them in its own steps
    async terminal(steps, args = [], { color = false, answers = "yn" } = {}) {
      if (answers) steps = [["Do you have a paid Claude plan? (y / n) ", answers[0]], ["Do you have a ChatGPT plan? (y / n) ", answers[1]], ...steps];
      const job = JSON.stringify({ argv: ["bash", path.join(repo, "install.sh"), ...args], cwd: repo, env, steps, color });
      const { stdout } = await exec("python3", ["-c", DRIVER, job], { env: process.env, timeout: 120000, maxBuffer: 1 << 24 });
      return JSON.parse(stdout);
    },
    // the facilitator command of this copy of the checkout, on the same fake
    // PATH and home: piped has no terminal, terminal answers on a pseudo one
    async commandPiped(args) {
      return exec("python3", [path.join(repo, "facilitator"), ...args], { cwd: repo, env }).then(
        ({ stdout, stderr }) => ({ code: 0, text: stdout + stderr }),
        error => ({ code: error.code, text: error.stdout + error.stderr }));
    },
    async commandTerminal(args, steps, { color = false } = {}) {
      const job = JSON.stringify({ argv: ["python3", path.join(repo, "facilitator"), ...args], cwd: repo, env, steps, color });
      const { stdout } = await exec("python3", ["-c", DRIVER, job], { env: process.env, timeout: 120000, maxBuffer: 1 << 24 });
      return JSON.parse(stdout);
    },
  };
}

module.exports = { sandbox, root } satisfies Api;
export type Api = { sandbox: typeof sandbox; root: typeof root };
