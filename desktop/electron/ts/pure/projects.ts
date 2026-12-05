// the board's lanes as the terminal needs them, from the board's own GET /state: each
// lane's folder (pwds), its name, and, for a project made on one of the person's
// servers, that server's name (app/server.py, _post_project_route). such a project's
// folder is a path on that server, which the board never follows on this Mac
// (_lane_server): the same path here is another folder, or none. so its shell runs in
// this Mac's home folder, the page says where the project's folder is, and nothing
// here ever logs in to the server
function readLanes(state: UncheckedJson | null): Lanes {
  const s: UncheckedJson = state && typeof state === "object" ? state : {};
  const pwds = s.pwds && typeof s.pwds === "object" ? s.pwds : {};
  const known = s.remote && s.remote.servers && typeof s.remote.servers === "object" ? s.remote.servers : {};
  const names: Record<string, string> = {};
  const servers: Record<string, string> = {};
  for (const p of Array.isArray(s.projects) ? s.projects : []) {
    if (!p || typeof p.id !== "string") continue;
    names[p.id] = typeof p.name === "string" && p.name ? p.name : p.id;
    if (typeof p.server === "string" && p.server) {
      const one = known[p.server];
      servers[p.id] = one && typeof one.name === "string" && one.name ? one.name : p.server;
    }
  }
  return { pwds, names, servers };
}

// the project message for a lane: a server project's shell starts in home
function projectFor(lanes: Lanes, lane: string, home: string): ProjectMessage {
  const name = lanes.names[lane] || lane;
  if (lanes.servers[lane]) return { lane, name, folder: home, server: lanes.servers[lane] };
  return { lane, name, folder: typeof lanes.pwds[lane] === "string" ? lanes.pwds[lane] : "" };
}

module.exports = { readLanes, projectFor } satisfies Api;
export type Api = { readLanes: typeof readLanes; projectFor: typeof projectFor };
