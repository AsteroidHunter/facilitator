// the menu bar item's menu (C2), as data: a first line, disabled, with the board's
// state as the guard last told it; Open Facilitator; Open at Login (the app menu's
// own setting, pure/login.js); Quit Facilitator. the click handlers come from
// main.js, so this file stays free of electron
function stateLine(board: TrayBoard | null): string {
  if (board && board.state === "running") return `Board running on port ${board.port}`;
  if (board && board.state === "stopped") return "The board was stopped";
  if (board && board.state === "failed") return "The board could not start";
  return "Starting the board";
}

// the board's state for the line, from one of the guard's events, or the state as
// it was when the event says nothing new
function boardStateAfter(board: TrayBoard, event: GuardEvent | null): TrayBoard {
  if (!event) return board;
  if (event.event === "ready") {
    const m = /:(\d+)\/$/.exec(event.url || "");
    return { state: "running", port: m ? Number(m[1]) : board.port };
  }
  if (event.event === "refused") return { state: event.reason === "board-stopped" ? "stopped" : "failed", port: board.port };
  if (["probing", "starting", "lost", "moved"].includes(event.event)) return { state: "starting", port: board.port };
  return board;
}

function trayTemplate({ board, login, on }: { board: TrayBoard; login: LoginItem | null; on: TrayHandlers }): MenuItem[] {
  const item = login || { label: "Open at Login", checked: false, action: "skip" };
  return [
    { id: "tray-state", label: stateLine(board), enabled: false },
    { type: "separator" },
    { id: "tray-open", label: "Open Facilitator", click: () => on.open() },
    { id: "tray-login", label: item.label, type: item.action === "settings" ? "normal" : "checkbox",
      checked: item.checked, click: () => on.login() },
    { type: "separator" },
    { id: "tray-quit", label: "Quit Facilitator", click: () => on.quit() },
  ];
}

module.exports = { trayTemplate, stateLine, boardStateAfter } satisfies Api;
export type Api = { trayTemplate: typeof trayTemplate; stateLine: typeof stateLine; boardStateAfter: typeof boardStateAfter };
