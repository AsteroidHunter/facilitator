// types for the board's tests of batch b4, global, types only

// ---- the browser tests of batch b4 that serve their own copy of the board -----------

// node's http server, named so an interface can extend it (OwnBoardCopyPortProbe)
type OwnBoardCopyHttpServer = import("node:http").Server;
// an http server a browser test binds to a free loopback port and then reads the port
// of (freePort in spotify-app-id-browser, tabs-and-read-state-browser,
// shared-shortcuts-browser and workspace-pages-browser): bound to a port, its address is
// the port's, never a pipe's name
interface OwnBoardCopyPortProbe extends OwnBoardCopyHttpServer {
  address(): import("node:net").AddressInfo;
}
// a copy of server.py a browser test starts with its stdout and stderr piped to it
// (spawn with stdio ["ignore", "pipe", "pipe"] in spotify-app-id-browser,
// tabs-and-read-state-browser, shared-shortcuts-browser and workspace-pages-browser)
type OwnBoardCopyChild = import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;

// ---- spotify-app-id-browser.test.cts ---------------------------------------------

// a page spotify-app-id-browser.test.cts's openBoard opens: a page whose pageerror
// listener takes the error as a catch does (BrowserFixturePage), with the messages of
// the errors the page has thrown kept on it (page.errors)
type SpotifyAppIdPage = BrowserFixturePage & { errors: string[] };

// ---- update-over-settings-browser.test.cts --------------------------------------

// the wait for a target update-over-settings-browser.test.cts makes after it opens its
// window: its predicate reads the CDP target id puppeteer keeps on a target (internal
// to puppeteer, so missing from its types)
interface UpdateOverSettingsTargetWait {
  waitForTarget(predicate: (target: RespHarnessTarget) => boolean, options?: import("puppeteer-core").WaitForTargetOptions): Promise<import("puppeteer-core").Target>;
}
// the test Chrome update-over-settings-browser.test.cts connects to (browser):
// puppeteer's browser, with that wait
type UpdateOverSettingsBrowser = UpdateOverSettingsTargetWait & import("puppeteer-core").Browser;

// ---- workspace-pages-browser.test.cts -------------------------------------------

// a workspace page as /state lists it under its lane (_page_record in server.py), as
// workspace-pages-browser.test.cts reads it: its id, its kind ("board" or "blank") and
// when it was made
interface WorkspacePagesPage {
  id: string;
  kind: string;
  created: number;
}
// the board's /state as workspace-pages-browser.test.cts reads it (state): the board's
// reading, with each lane's pages in their order
interface WorkspacePagesBoardState extends BoardState {
  pages: Record<string, WorkspacePagesPage[]>;
}

// ---- shared-shortcuts-browser.test.cts ------------------------------------------

// an undo chord as shared-shortcuts-browser.test.cts's watchUndoKeys records it on the
// page (window.__undoKeys): its key, the command, control and shift keys held, and
// whether anything canceled it
interface SharedShortcutsUndoKey {
  key: string;
  meta: boolean;
  ctrl: boolean;
  shift: boolean;
  prevented: boolean;
}
// a key as shared-shortcuts-browser.test.cts's watchKeys records it on the page
// (window.__keysSeen): its key, and whether anything canceled it
interface SharedShortcutsKeySeen {
  key: string;
  prevented: boolean;
}
// a walker over a title's text nodes (titleCaret in shared-shortcuts-browser.test.cts,
// document.createTreeWalker with NodeFilter.SHOW_TEXT): every node it hands back is a
// text node
interface SharedShortcutsTextWalker extends TreeWalker {
  nextNode(): Text | null;
}
// the picture panel's seat (#magic3) as shared-shortcuts-browser.test.cts seats a
// picture on it by hand: the board keeps the panel's parts on its seat as _p3
// (HomeSeat in app/ts/pages/board/page.d.ts), and the test hands it the picture alone
interface SharedShortcutsPictureSeat extends HTMLElement {
  _p3?: { img: HTMLImageElement } | null;
}

// ---- page globals and element members the shared declaration files lack -------

// browse: the pages' browse(id) (index.html's and m.html's), the card put on show
// without its being read (tab-order-lists.test.cts: p.page.evaluate(id => browse(id), want[0]))
declare var browse: any;
// __focusins: the count of focus moves a test keeps on the page's window
// (update-over-settings-browser.test.cts: globalThis.__focusins++)
declare var __focusins: any;
