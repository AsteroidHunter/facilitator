// the app's own log lines (root S13): the app sends kind and fields to the guard as
// `log {...}`; the guard stamps ts, level and src and is the only writer of
// desktop-electron-YYYYMMDD.log. lines made while no guard is listening (before its
// hello, or between a guard's exit and the next one's hello) wait here
const WAITING_MAX = 500;

function createLog() {
  let sink: ((text: string) => void) | null = null;
  const waiting: string[] = [];
  function log(line: LogLine) {
    const text = JSON.stringify(line);
    if (sink) {
      sink(text);
      return;
    }
    waiting.push(text);
    if (waiting.length > WAITING_MAX) waiting.shift();
  }
  log.attach = (send: (text: string) => void) => {
    sink = send;
    while (waiting.length && sink === send) send(waiting.shift()!);
  };
  log.detach = () => { sink = null; };
  log.pending = () => waiting.length;
  return log;
}

module.exports = { createLog } satisfies Api;
export type Api = { createLog: typeof createLog };
