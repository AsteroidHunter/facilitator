// which terminal shells have a job running, the way Terminal.app decides whether to
// ask before closing: any process under the shell other than screen and tmux, its
// own exceptions by default (they outlive the terminal). read from one ps listing:
// pid, parent pid and command, the command a path or a login shell's "-zsh"
const QUIET = new Set(["screen", "tmux"]);

function commandName(comm: string): string {
  return String(comm || "").trim().split("/").pop()!.replace(/^-/, "");
}

// "  pid  ppid command" lines, as ps -A -o pid=,ppid=,comm= writes them
function parsePs(text: string): PsRow[] {
  const rows: PsRow[] = [];
  for (const line of String(text || "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), name: commandName(m[3]) });
  }
  return rows;
}

// the names of the processes under one shell that count as a running job, in the
// order ps listed them, each once
function jobsUnder(rows: PsRow[], shellPid: number): string[] {
  const children: Map<number, PsRow[]> = new Map();
  for (const r of rows) {
    if (!children.has(r.ppid)) children.set(r.ppid, []);
    children.get(r.ppid)!.push(r);
  }
  const names: string[] = [];
  const seen = new Set([shellPid]);
  const queue = [...(children.get(shellPid) || [])];
  while (queue.length) {
    const r = queue.shift()!;
    if (seen.has(r.pid)) continue;
    seen.add(r.pid);
    if (!QUIET.has(r.name) && !names.includes(r.name)) names.push(r.name);
    queue.push(...(children.get(r.pid) || []));
  }
  return names;
}

// "sleep (alpha), vim (beta)": what the question names, a shell's lane after its jobs
function describeJobs(jobs: ShellJobs[], withLane: boolean): string {
  return jobs.map(j => j.names.join(", ") + (withLane && j.lane ? ` (${j.lane})` : "")).join(", ");
}

module.exports = { QUIET, parsePs, jobsUnder, describeJobs, commandName } satisfies Api;
export type Api = { QUIET: typeof QUIET; parsePs: typeof parsePs; jobsUnder: typeof jobsUnder; describeJobs: typeof describeJobs; commandName: typeof commandName };
