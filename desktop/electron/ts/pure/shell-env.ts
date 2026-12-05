// the shell a terminal tab runs and the environment it starts with. the shell is
// the account's login shell (the one the system's user record names, as Terminal.app
// starts it), run as a login shell; the environment is the app's own less what
// belongs to the app, its engine or the board it runs, plus what a terminal says
// about itself. nothing here reads a file
const FALLBACK_SHELL = "/bin/zsh";
// what the app, chromium or node set for themselves, and the board's own variables,
// which belong to the board the app runs and not to a person's shell
const DROPPED_PREFIXES = ["FACILITATOR_", "ELECTRON_", "CHROME_", "npm_"];
const DROPPED = new Set(["NODE_OPTIONS", "NODE_PATH", "GOOGLE_API_KEY", "GOOGLE_DEFAULT_CLIENT_ID",
  "GOOGLE_DEFAULT_CLIENT_SECRET", "ORIGINAL_XDG_CURRENT_DESKTOP", "TERM_PROGRAM", "TERM_PROGRAM_VERSION",
  "TERM_SESSION_ID", "COLUMNS", "LINES", "TMUX", "TMUX_PANE", "STY", "WINDOW", "WINDOWID", "TERMCAP",
  "PWD", "OLDPWD", "SHLVL", "_"]);

// the account's shell when it is a path, else SHELL, else zsh, macOS's own default
function loginShell(accountShell: string | null | undefined, envShell: string | undefined): string {
  for (const s of [accountShell, envShell])
    if (typeof s === "string" && s.startsWith("/") && !/\s/.test(s)) return s;
  return FALLBACK_SHELL;
}

// -l is how a login shell is asked for by name (zsh, bash, fish, tcsh and ksh all
// take it), which Terminal.app gets through login(1)
function shellArgs(): string[] {
  return ["-l"];
}

// "en-US" -> "en_US.UTF-8", for a session that has no LANG, as Terminal.app sets it
function langFor(locale: string | undefined): string {
  const m = /^([a-z]{2,3})(?:[-_]([A-Za-z]{2}))?/.exec(String(locale || ""));
  if (!m) return "en_US.UTF-8";
  return m[2] ? `${m[1]}_${m[2].toUpperCase()}.UTF-8` : `${m[1]}_${m[1].toUpperCase()}.UTF-8`;
}

function shellEnv(base: EnvVars | null, { shell, home, user, locale, version }: ShellFacts): Environment {
  const env: Environment = {};
  for (const [name, value] of Object.entries(base || {})) {
    if (typeof value !== "string") continue;
    if (DROPPED.has(name) || DROPPED_PREFIXES.some(p => name.startsWith(p))) continue;
    env[name] = value;
  }
  env.HOME = env.HOME || home;
  if (user) {
    env.USER = env.USER || user;
    env.LOGNAME = env.LOGNAME || user;
  }
  env.SHELL = shell;
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.TERM_PROGRAM = "Facilitator";
  if (version) env.TERM_PROGRAM_VERSION = String(version);
  if (!env.LANG && !env.LC_ALL) env.LANG = langFor(locale);
  if (!env.PATH) env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  return env;
}

module.exports = { FALLBACK_SHELL, loginShell, shellArgs, shellEnv, langFor } satisfies Api;
export type Api = { FALLBACK_SHELL: typeof FALLBACK_SHELL; loginShell: typeof loginShell; shellArgs: (shell?: string) => string[]; shellEnv: typeof shellEnv; langFor: typeof langFor };
