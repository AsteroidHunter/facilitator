// what the board's live line worker (board-line-worker.js) reads of board-line.js, which
// it loads into its own scope: the worker's side of the line, handed the worker's
// scope. workers only, global, types only
declare var BoardLine: { worker(scope: WorkerGlobalScope): void };
