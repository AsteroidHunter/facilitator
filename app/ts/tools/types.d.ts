// the page probe3.ts opens. it reads the message of each uncaught error the board's
// page throws (page.on("pageerror", e => ... e.message)), which puppeteer types
// unknown, since a page may throw anything; the board's page throws errors, so the
// page is cast to this type where it is opened
type ProbePage = { on(type: "pageerror", handler: (error: Error) => unknown): unknown } & import("puppeteer-core").Page;
