/* The phone page's service worker: what lets /m be added to a home screen and
   what shows a notification when a browser hands it the board's push (iOS 18.4
   and later shows the board's notifications itself and never runs this; see the
   push listener, and cardOrPage for what its tap does).

   The page navigation must reach the server, because the server may return
   either the board or the sign-in page. It is answered from a kept copy of the
   page only when the server itself says that copy is current: the open asks
   with the mark the copy is held by, and a 304 is the server saying so (see
   openPage). Without that answer, and only when the server cannot give one, the
   white "server down" screen (below) is put in its place, never the kept page.
   Readings and commands always go straight to the server. The page open's wait
   is on its first answer only: a Mac that has said nothing at all for 8 seconds
   gets the down screen, and one that has started answering is waited for however
   slow the rest of the page is, since a slow page is still a page.

   The app's own code (the page and the shared scripts, sheets and the squid in
   KEPT_FILES) is kept between starts, each under the mark of its bytes, in the
   cache CODE_CACHE. Every answer to the page's open lists the mark the server
   holds each file under now, and a file is answered from its kept copy exactly
   when the copy carries that mark. A file whose mark has moved, or that was
   never kept, is asked of the server on that same start and waited for however
   long it takes, and an older copy is never served in its place: the page runs
   on the latest files or does not start (m.html then shows the down screen).
   The editor bundle and the white screen's font files below are kept too, as
   they always were, by the cache name.

   No board data is kept here, in this worker or in its caches (which every
   update of the worker empties but the two above, so nothing of the board's would
   outlive one). The page itself keeps one thing between starts: the cards of the
   reading it last held, text included, in its own IndexedDB (6-phone.ts, THE CARDS
   KEPT BETWEEN OPENS), so that the next start is sent only the cards that changed
   since instead of the whole board. They are never shown on their own: the page's
   startup screen waits for a live reading before it shows the board, and that
   reading is laid over them, so a kept copy shortens the download and can never
   make a start look connected when it was not. They are wiped at sign out, when a
   reading is answered with a 401 or a 403, and on the sign-in page. */

/* New cache name drops previously kept authenticated pages and manifests. */
const CACHE = "facilitator-m-14";
/* The app's own code, kept by mark (see the top of this file). The name never
   needs a new number: every entry is checked against the board's list before it
   is used. It begins with facilitator-m- so that signing out (m.html signOut)
   clears it with the rest. */
const CODE_CACHE = "facilitator-m-code";
/* where the kept page and the last list the board sent are held in CODE_CACHE;
   the second is an address the board never serves */
const KEPT_PAGE = "/m";
const KEPT_LIST = "/m-sw-kept/files";
/* The files kept by mark: the shared scripts and sheets the page loads at start
   or on first use, and the squid it paints the phone's own launch image from.
   It is the board's PHONE_KEPT_FILES (server.py), held equal by
   tests/test_phone_code_list.py. A file with a query is not one of them. */
const KEPT_FILES = [
  "/card-tokens.css", "/home-widgets.css", "/card-markdown.js", "/card-logic.js", "/magic-box.js",
  "/card-report.js", "/compose-format.js", "/dictation.js", "/dictation-worklet.js", "/home-widgets.js",
  "/m-splash.js", "/board-line.js", "/folder-picker.js", "/folder-picker.css", "/m-splash-squid.png",
];
/* The Mac's own address (a Mac browser that opened /m itself) reaches the board with
   no network, reads every file fresh and keeps nothing here. */
const LOOPBACK_HOST = /^(localhost|127\.[\d.]+|\[::1\])$/;
/* The vendored editor the composer's typed formatting is drawn with, kept on
   the same terms as the squid and for the same two reasons. It is one prebuilt
   file of about 1.6 MB that never changes between rebuilds, so asking the board
   for it on every open would spend that much of the phone's connection each
   time for a file that is always the same; and it is asked for on its own so a
   build where it is missing cannot take anything else down with it. A rebuilt
   bundle arrives with the cache name above. */
const VENDORED = "/cm-markdown.js";
/* The web fonts the white screen below is set in: the board's font sheet and the
   two files of it the screen draws its words and its spinner from (IBM Plex Mono 400
   and 500, latin). They are kept on the same terms as the
   editor, because that screen is shown exactly when the Mac cannot be reached,
   and a sheet asked of the Mac then would leave the words in the fallback face.
   A changed font arrives with the cache name above. */
const FONTS = ["/fonts/board.css", "/fonts/ibm-plex-mono-400-latin.woff2", "/fonts/ibm-plex-mono-500-latin.woff2"];

/* A record of each push, and of each tap on a notification, kept in the
   worker's own database because the board may be out of reach when one happens
   and the page may not be open. Only fixed words and numbers are kept, never
   the push's title or any address; a tap keeps the card's id and its own tap
   id. The records go to the client log when a request to the board has just
   worked, or when the page opens, and are removed once the board has taken
   them. The oldest are dropped past the cap. A cache would not do: the
   activate step below deletes every cache that is neither CACHE nor
   CODE_CACHE. A record with no
   kind is a push; a tap's is "notifytapready" or "notifytap". */
const PUSH_LOG_DB = "facilitator-m-push-log";
const PUSH_LOG_STORE = "pushes";
const PUSH_LOG_KEEP = 50;
const PUSH_LOG_BATCH = 20;        // the most reports the board takes in one request
const PUSH_LOG_DEADLINE_MS = 4000;

/* The white screen a page open shows when the server cannot answer it: the same
   screen m.html draws when the app is opened and its first reading is not
   answered, with the same icon, words, typeface, sizes, colours and centring. The rules and the
   markup here are a copy of that screen's, and
   tests/phone-server-down-fresh-open.test.cjs compares the two, so change them
   together. The whole page lives in this file
   on purpose: the browser keeps the worker's own script and runs it with no
   network, so there is nothing else to have kept before the server goes away.

   An answer of 502, 503 or 504 is what a proxy in front of a stopped server
   says; anything else, a refusal included, is the server answering. A page
   open that has had no answer at all for FIRST_ANSWER_MS gets the screen too:
   a Mac that cannot be reached (Tailscale off, its Wi-Fi off, asleep) may
   never fail the request, it just never answers. Under the words the screen
   counts down to its next try, the same count m.html runs (downRetry below).
   Each try asks for the page this screen stands in for, with the same time for
   its answer to start, and only a page that comes back reloads the screen into
   the app, so a broken page is never reloaded into over and over. */
const DOWN_STATUS = [502, 503, 504];
const FIRST_ANSWER_MS = 8000;
const DOWN_WORDS = "Your board isn't answering";
const DOWN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m6.5 8 3.5 3.5m0-3.5-3.5 3.5m7.5-3.5 3.5 3.5m0-3.5-3.5 3.5"/><path d="M8.5 17c1-1.2 2.2-1.8 3.5-1.8s2.5.6 3.5 1.8"/></svg>';
const DOWN_RETRY = '<p class="retry" aria-live="off"><span class="spin" aria-hidden="true"></span>Trying again<span class="in"> in 3 seconds</span></p>';
const DOWN_MARKUP = '<div id="serverdown" role="alert"><div class="say"><p>' + DOWN_ICON + DOWN_WORDS + '</p>' + DOWN_RETRY + '</div></div>';
/* the page's first web font sheet, the one m.html asks for, so the words are in
   the same face; the worker answers it from the copy it keeps (FONTS) */
const DOWN_FONTS = "/fonts/board.css";
const DOWN_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#FFFFFF">
<title>facilitator</title>
<style>
  :root{--ink:#211D17; --sans:"IBM Plex Sans", -apple-system, sans-serif; --mono:"IBM Plex Mono", ui-monospace, monospace; --root-h:100%}
  @media (display-mode:standalone){ :root{--root-h:100vh} }
  *{box-sizing:border-box}
  html{height:var(--root-h); -webkit-text-size-adjust:100%}
  body{
    margin:0; background:#FFFFFF; color:var(--ink);
    position:fixed; left:0; top:0; width:100%; height:100%;
    overflow:hidden;
    -webkit-tap-highlight-color:transparent;
  }
  #serverdown{
    display:none; position:fixed; left:0; right:0; top:0; height:var(--screen-h, var(--root-h)); z-index:50;
    align-items:center; justify-content:center; padding:0 24px;
    background:#FFFFFF; color:var(--ink); font:400 17px/1.4 var(--mono); text-align:center;
    -webkit-user-select:none; user-select:none;
  }
  body.down #serverdown{display:flex}
  /* the words and the count under them are two lines of one box, both starting
     at its left edge with no indent, so the T of "Trying" stands under the Y
     of "Your". the face and the spinner hang to the left of that edge, out of the
     lines, so neither moves a letter by being there or not. the box's margin is
     the face's width and its gap, so the words stand where they always stood */
  #serverdown .say{position:relative; padding-left:1.4em; text-align:left}
  #serverdown p{margin:0; position:relative}
  #serverdown svg, #serverdown .spin{position:absolute; right:100%; top:.225em; width:1em; height:1em; margin-right:.4em}
  /* the count is a line of no height where it stands, under the words, its
     words drawn past that edge: the box is one line tall, so the words stay at
     the middle of the screen, and as wide as the wider of the two lines, so the
     pair of them stand in the middle of it however long the second is */
  #serverdown .retry{height:0; overflow:visible; white-space:nowrap}
  /* the card spinner's mark, turn and fade (card-tokens.css .cardspin, and
     Home's refresh marker), written out because this screen has no sheet */
  #serverdown .spin{opacity:0}
  #serverdown .spin::before{content:"|"; display:block; font:600 1em/1em var(--mono); text-align:center;
    animation:downturn .8s steps(4) infinite}
  @keyframes downturn{to{transform:rotate(180deg)}}
  #serverdown .in, #serverdown .spin{transition:opacity .26s cubic-bezier(.42,.06,.38,1)}
  #serverdown .trying .in{opacity:0}
  #serverdown .trying .spin{opacity:1}
  /* a screen that waits on the person or the connection, not on a count: no count, no spinner */
  #serverdown.still .in, #serverdown.still .spin{display:none}
  @media (prefers-reduced-motion: reduce){
    #serverdown .spin::before{animation:none}
    #serverdown .in, #serverdown .spin{transition:none}
  }
</style>
</head>
<body class="down">
${DOWN_MARKUP}
<script>
  // an installed app on iOS is measured by the screen, as m.html does
  if (navigator.standalone) {
    document.documentElement.style.setProperty("--screen-h", screen.height + "px");
  }
  // the web font sheet, asked for without holding any paint, as m.html asks
  {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.media = "print";
    link.addEventListener("load", () => { link.media = "all"; }, { once: true });
    link.href = ${JSON.stringify(DOWN_FONTS)};
    document.head.appendChild(link);
  }
  // the count to each try, and at once when the phone wakes or comes back
  // online. a try asks for this same page, as the reload would, with the same
  // time for its answer to start; only a page that comes back is the app, so
  // only then does the screen reload into it, still saying Trying again. the
  // page's own words are not waited for: the reload asks for them again
${downRetry}
${downWords}
${downOffline}
  // what the screen says follows the connection: the phone's own words while it has none. the
  // element is not named screen: a const of that name in this script stands in the way of the
  // page's global, which the installed app's line above reads (screen.height)
  const downScreen = document.getElementById("serverdown");
  const face = () => downWords(downScreen, downOffline() ? "phone" : "board");
  face();
  addEventListener("online", face);
  addEventListener("offline", face);
  const retry = downRetry(document.querySelector("#serverdown .retry"), async () => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ${FIRST_ANSWER_MS});
    try {
      const answer = await fetch(location.href, { cache: "no-store", signal: stop.signal });
      if (!answer.ok) return false;
      location.reload();
      return true;
    } catch (error) {
      return false;   // still down: the count starts again
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  });
  retry.start();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) retry.now(); });
  addEventListener("online", () => retry.now());
</script>
</body>
</html>
`;

function downPage() {
  return new Response(DOWN_PAGE, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

// The mark an ETag carries, whatever way it is written ("abc", W/"abc").
function etagMark(etag: string | null) {
  return etag ? etag.replace(/^W\//, "").replace(/^"(.*)"$/, "$1") : "";
}

// The board's list of the marks it holds each kept file under, as it sends it
// ("/card-logic.js=0123456789ab, ..."). null when the answer carries none, which
// is any answer but the board page's own.
function parseKeptList(header: string | null) {
  if (header === null) return null;
  const list = new Map<string, string>();
  for (const part of header.split(",")) {
    const [path, mark] = part.trim().split("=");
    if (KEPT_FILES.includes(path) && /^[0-9a-f]{12}$/.test(mark || "")) list.set(path, mark);
  }
  return list;
}

// The list the board sent with the open of this start: held here, and stored
// beside the code too, because the browser may stop an idle worker between the
// open and the files the page then asks for. Taken from the board with every
// open, so one start's list never outlives it: a list that could not be stored
// is taken out of the store, not left there for the next start to read, and an
// open that brings no list at all takes the held one and the stored one away
// (dropKeptList), so nothing is served from the kept copies until a list comes.
// The list is held before it is written, so a write that never finishes cannot
// leave the files without it.
let keptList: Map<string, string> | null = null;
let keptListRead: Promise<Map<string, string> | null> | null = null;
async function holdKeptList(list: Map<string, string>) {
  keptList = list;
  try {
    const cache = await caches.open(CODE_CACHE);
    await cache.put(KEPT_LIST, new Response(JSON.stringify([...list]), { headers: { "content-type": "application/json" } }));
  } catch (error) {
    try { await (await caches.open(CODE_CACHE)).delete(KEPT_LIST); } catch (again) {}
  }
}

// An open that came back with no list (the sign-in page, a board that sends none,
// a proxy that drops the header): the files are asked of the board, as with a list
// of no marks, and a later life of this worker finds nothing stored to believe.
async function dropKeptList() {
  keptList = new Map();
  try { await (await caches.open(CODE_CACHE)).delete(KEPT_LIST); } catch (error) {}
}

// The list in force: the one held, or else the one stored by an earlier life of
// this worker; null when there is none (the board is then asked for every file).
function currentKeptList() {
  if (keptList) return Promise.resolve(keptList);
  return keptListRead ||= (async () => {
    try {
      const stored = await (await caches.open(CODE_CACHE)).match(KEPT_LIST);
      const pairs: unknown = stored ? await stored.json() : null;
      if (!Array.isArray(pairs)) return null;
      return keptList ||= new Map(pairs.filter((pair): pair is [string, string] => Array.isArray(pair)
        && KEPT_FILES.includes(pair[0]) && typeof pair[1] === "string"));
    } catch (error) {
      return null;
    }
  })();
}

async function keptPage() {
  try { return await (await caches.open(CODE_CACHE)).match(KEPT_PAGE); } catch (error) { return undefined; }
}

async function keepPage(answer: Response) {
  try { await (await caches.open(CODE_CACHE)).put(KEPT_PAGE, answer); } catch (error) {}
}

// What an open's answer says about the files kept: the list it brought is held
// (and the page kept, when it is a page that came whole), and an answer with no
// list takes the list away. Never decides what the open answers.
async function keepAnswer(event: FetchEvent, answer: Response, held: Response | undefined) {
  let list: Map<string, string> | null = null;
  try {
    const page = answer.status === 304 ? !!held : answer.status === 200 && !!answer.headers.get("etag");
    list = page ? parseKeptList(answer.headers.get("x-phone-files")) : null;
  } catch (error) {}
  if (!list) return dropKeptList();
  await holdKeptList(list);
  try { if (answer.status === 200) event.waitUntil(keepPage(answer.clone())); } catch (error) {}
}

// The page open, asked of the server every time. A failed request, a proxy's
// 502, 503 or 504, or no answer at all within FIRST_ANSWER_MS gets the down
// screen; every other answer is passed on as it came. The limit is on the answer
// starting and is gone once it has: the body that follows is the browser's to
// read, however slowly it comes. The request is passed on exactly as the
// navigation made it (a signal would make it a script's fetch, which the board
// tells apart), so a request cut off here is left to settle on its own.
//
// With a kept page the open asks with the mark the copy is held by (the same
// address, query and all, as one fetch of its own, never from the HTTP cache). The
// board answers 304 when nothing in the page has changed, and then the kept page
// is the answer, as a 200; the same answer lists the marks of the files, which is
// what keptFile reads next. A 200 that carries a mark is a page that changed: it
// is the answer, loaded on this same start, and kept in place of the old one.
// A 200 with no mark (the sign-in page) or any other answer is passed on and
// keeps nothing, and as it brings no list it takes the list away (keepAnswer):
// the kept copies are not served again until an open brings one. The kept page
// is shown only on a 304: no answer, a failed request or a 502, 503 or 504 is the
// down screen, so an app that is signed out or cannot reach its board is told so,
// as it always was. A Mac's own address (LOOPBACK_HOST) keeps nothing and asks as
// the navigation did.
//
// The one limit covers the Cache Storage calls of the open as well: a read of the
// kept page that never finishes is the down screen at the limit, and a write of
// the list that never finishes lets the answer through at the limit. The kept page
// is written on the side (waitUntil), where nothing waits for it.
async function openPage(event: FetchEvent) {
  const request = event.request;
  const keeping = !LOOPBACK_HOST.test(new URL(request.url).hostname);
  let timer: number | null = null;
  const silence = new Promise<null>(resolve => { timer = setTimeout(resolve, FIRST_ANSWER_MS, null); });
  try {
    let held: Response | undefined;
    let answer;
    try {
      const read = keeping ? await Promise.race([keptPage(), silence]) : undefined;
      if (read === null) return downPage();
      held = read;
      const mark = held?.headers.get("etag");
      const asked = held && mark
        ? new Request(request.url, { headers: { "If-None-Match": mark }, cache: "no-store", credentials: "same-origin", redirect: "manual" })
        : request;
      answer = await Promise.race([fetch(asked), silence]);
    } catch (error) {
      return downPage();
    }
    if (answer === null || DOWN_STATUS.includes(answer.status)) return downPage();
    if (!keeping) return answer;
    // what is kept never decides what the page open answers: a failure in it leaves the answer as it came
    try { await Promise.race([keepAnswer(event, answer, held), silence]); } catch (error) {}
    return answer.status === 304 && held ? held : answer;
  } finally {
    clearTimeout(timer!);
  }
}

// A kept file: from the copy when its mark is the one the board listed with this
// start's open, otherwise from the board, however long that takes, and kept. An
// older copy is never the answer, not even when the download fails, which is the
// browser's failure to report as if the worker were not here. No list at all (a
// page loaded before this worker took over) is every file asked of the board.
async function keptFile(event: FetchEvent, path: string) {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CODE_CACHE);
    const mark = (await currentKeptList())?.get(path);
    const have = mark ? await cache.match(path) : undefined;
    if (have && mark && etagMark(have.headers.get("etag")) === mark) return have;
  } catch (error) {}
  const fresh = await fetch(event.request);
  if (cache && fresh.status === 200 && fresh.headers.get("etag")) event.waitUntil(cache.put(path, fresh.clone()).catch(() => {}));
  return fresh;
}

/* THE WHITE SCREEN'S COUNT TO ITS NEXT TRY. Never run in the worker: the down
   screen above carries its source, and m.html runs a copy of it, which
   tests/phone-server-down-retry.test.cjs holds to being the same text.

   Under the words the line reads "Trying again in 3 seconds", then 2, then
   "1 second", a second apart. Just before zero the "in N seconds" fades out and
   the spinner fades in to the left of "Trying again" (the CSS fade is FADE_MS), and
   at zero ask() makes the try. A try that is answered resolves true and the
   screen goes; one that is not resolves false and the count starts again, once
   the spinner has made at least one whole turn, so a try refused at once is
   still seen being made. now() skips what is left of a count. */
function downRetry(line: DownRetryLine, ask: () => Promise<boolean>){
  const GAP_S = 3, FADE_MS = 260, TURN_MS = 800;
  const words = line.querySelector(".in");
  let timers: number[] = [], on = false, trying: object | null = null;
  const at = (ms: number, then: () => void) => { timers.push(setTimeout(then, ms)); };
  const clear = () => { for (const timer of timers) clearTimeout(timer); timers = []; };
  const say: (n: number) => void = n => { words.textContent = " in " + n + (n === 1 ? " second" : " seconds"); };
  function count(){
    clear();
    say(GAP_S);
    line.classList.remove("trying");
    for (let n = GAP_S - 1; n >= 1; n--) at((GAP_S - n) * 1000, () => say(n));
    at(GAP_S * 1000 - FADE_MS, () => line.classList.add("trying"));
    at(GAP_S * 1000, run);
  }
  async function run(){
    clear();
    line.classList.add("trying");
    const mine = trying = {};
    const began = Date.now();
    let answered = false;
    try { answered = await ask(); } catch (_) {}
    if (trying !== mine) return;   // stopped, or started over, while it ran
    trying = null;
    if (!answered) at(Math.max(0, began + TURN_MS - Date.now()), count);
  }
  return {
    start(){ if (!on){ on = true; count(); } },
    stop(){ if (on){ on = false; trying = null; clear(); line.classList.remove("trying"); } },
    now(){ if (on && !trying) run(); },
  };
}

/* THE WHITE SCREEN'S WORDS. Never run in the worker: the down screen above carries
   its source, and m.html runs a copy of it, which
   tests/phone-server-down-retry.test.cjs holds to being the same text.

   The screen says what its page knows and nothing more. mode is "board" (the board
   did not answer, whatever the cause), "phone" (the device has no connection:
   navigator.onLine is false, which says so for certain, on a page that reaches the
   board over the network), "page" (the page's own script threw before its first
   board, the board having sent it), "signin" (the board answered that the sign-in
   is not taken, and a reopened app signs in again) or "refused" (a reading was
   answered with a 403, which no route of the board gives a reading: what refused
   it is not known, and nothing the person can do is known to help, so it says
   only that, and goes on trying). A screen that waits on the person or the
   connection, and not on a count, has no count and no spinner (.still). A line
   that waits with nothing moving beside it ends with a no-break space and "..." (the one
   line of "phone"), and one with a count or a spinner beside it ends with no dots, and
   none ends with a full stop. */
function downWords(screen: DownScreen, mode: string){
  const again = "Trying again";
  const words: Record<string, string[]> = {
    board: ["Your board isn't answering", again],
    phone: ["Your phone is offline", "Waiting for a connection\u00a0..."],
    page: ["This page didn't start", again],
    signin: ["This phone needs to sign in again", "Close the app and open it again"],
    refused: ["This phone's request was refused", again],
  };
  const says = words[mode] || words.board;
  const first = screen.querySelector("p")!.lastChild!, second = screen.querySelector(".retry")!.childNodes[1];
  first.textContent = says[0];
  second.textContent = says[1];
  screen.classList.toggle("still", mode === "phone" || mode === "signin");
}
/* WHETHER THE PAGE HAS NO CONNECTION AND NEEDS ONE. Never run in the worker, as
   downWords. The Mac's own address (the Mac board's window, and the phone page in
   its narrow view) reaches the board with no network, so Wi-Fi being off says
   nothing of it. */
function downOffline(){
  return navigator.onLine === false && !/^(localhost|127\.[\d.]+|\[::1\])$/.test(location.hostname);
}

// One transaction on the push record store; work gets the store and a setter
// for the value the call returns once the transaction has completed.
async function pushLogRun<T>(mode: IDBTransactionMode, work: (store: PushLogStore, give: (value: T) => void) => void): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(PUSH_LOG_DB, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(PUSH_LOG_STORE, { keyPath: "id", autoIncrement: true });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("blocked"));
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(PUSH_LOG_STORE, mode);
      let result!: T;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      work(tx.objectStore(PUSH_LOG_STORE), value => { result = value; });
    });
  } finally {
    db.close();
  }
}

function pushLogAdd(record: PushLogRecord) {
  return pushLogRun("readwrite", store => {
    store.add(record);
    store.getAllKeys().onsuccess = event => {
      const keys = event.target.result;
      for (const key of keys.slice(0, Math.max(0, keys.length - PUSH_LOG_KEEP))) store.delete(key);
    };
  });
}

function pushLogRows(): Promise<PushLogRecord[]> {
  return pushLogRun<PushLogRecord[]>("readonly", (store, give) => {
    store.getAll().onsuccess = event => give(event.target.result);
  });
}

function pushLogDrop(ids: IDBValidKey[]) {
  return pushLogRun("readwrite", store => { for (const id of ids) store.delete(id); });
}

function pushLogWhole(value: unknown, most: number) {
  return Math.max(0, Math.min(most, Math.round(Number(value)) || 0));
}

// One tap as the board takes it: fixed words, the card's id, the tap's id and
// bounded numbers. The opened word belongs to a tap that asked for a window.
function tapReport(row: PushLogRecord): PushLogReport {
  const report: PushLogReport = {
    kind: "notifytap", box: row.box, tap: row.tap,
    windows: pushLogWhole(row.windows, 1000), route: row.route, focus: row.focus,
  };
  if (row.route === "open") report.opened = row.opened;
  report.ms = pushLogWhole(row.ms, 600000);
  if (row.age != null) report.age = pushLogWhole(row.age, 7776000);
  return report;
}

function tapReadyReport(row: PushLogRecord): PushLogReport {
  const report: PushLogReport = {
    kind: "notifytapready", stage: row.stage, tap: row.tap, box: row.box,
    at: row.at, worker: row.worker,
  };
  if (row.stage === "ready") {
    report.windows = pushLogWhole(row.windows, 1000);
    report.visibility = row.visibility;
    report.focused = row.focused;
  }
  return report;
}

// The oldest records go first, 20 to a request, and a request the board did not
// take leaves its records where they are. Nothing here ever throws.
let pushLogSending: Promise<void> | null = null;
function pushLogFlush() {
  if (pushLogSending) return pushLogSending;
  pushLogSending = (async () => {
    try {
      const rows = await pushLogRows();
      for (let from = 0; from < rows.length; from += PUSH_LOG_BATCH) {
        const part = rows.slice(from, from + PUSH_LOG_BATCH);
        const now = Date.now();
        const reports = part.map(row => {
          if (row.kind === "notifytap") return tapReport(row);
          if (row.kind === "notifytapready") return tapReadyReport(row);
          const report: PushLogReport = { kind: "pushreceived", outcome: row.outcome };
          if (row.outcome === "skipped") report.reason = row.reason;
          report.ms = pushLogWhole(row.ms, 600000);
          report.status = pushLogWhole(row.status, 599);
          report.ago = pushLogWhole((now - row.at) / 1000, 7776000);
          report.n = pushLogWhole(row.id, 1e12);
          report.worker = row.worker;
          return report;
        });
        const answer = await fetch("/clientlog", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ page: "phone", reports }),
          signal: AbortSignal.timeout(PUSH_LOG_DEADLINE_MS),
        });
        if (!answer.ok) return;
        await pushLogDrop(part.map(row => row.id!));
      }
    } catch (error) {
    } finally {
      pushLogSending = null;
    }
  })();
  return pushLogSending;
}

// Keep one record, and when the board has just answered, send what is kept.
async function pushLogNote(record: PushLogRecord, reachable: boolean) {
  try {
    await pushLogAdd({ ...record, worker: CACHE });
    if (reachable) await pushLogFlush();
  } catch (error) {}
}

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      await cache.add(VENDORED).catch(() => {});
      for (const font of FONTS) await cache.add(font).catch(() => {});
    } catch (error) {}
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE && name !== CODE_CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

// Answer only a controlled page's request for this worker's actual cache name.
// The page does not infer a loaded worker version from the server's current file.
self.addEventListener("message", event => {
  if (event.data?.kind === "diagnostic-worker" && event.ports?.[0])
    event.ports[0].postMessage({ kind: "diagnostic-worker", cache: CACHE });
  // The page asks for the kept push records to be sent whenever it opens.
  if (event.data?.kind === "push-log-flush") event.waitUntil(pushLogFlush());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The navigation is an authentication decision. Never serve a kept board
  // shell in place of the server's sign-in page after a session has ended: the
  // server is asked every time, and the kept page is the answer only when the
  // server says it is current (openPage); the down screen stands in when it
  // cannot answer.
  if (request.mode === "navigate") {
    if (url.pathname === "/m") {
      const box = cardAsked(url);
      event.respondWith(box ? cardOrPage(event, box) : openPage(event));
    }
    return;
  }
  /* The things read from the copy by the cache's name, before the server is
     asked. The files of the app's own code are kept by mark instead (keptFile),
     because they change with a merge. These cannot: the editor is a vendored
     build that arrives with a new cache name or not at all, and reading it from
     the copy is what keeps the composer's formatting from costing 1.6 MB of the
     phone's connection on every open; the font files (FONTS) change the same
     way, and the white screen needs them when the server cannot be asked. The
     first download of each is waited for however long it takes. */
  if (url.pathname === VENDORED || FONTS.includes(url.pathname)) {
    event.respondWith((async () => {
      const kept = await caches.match(request);
      if (kept) return kept;
      const fresh = await fetch(request);
      if (fresh.ok) {
        const cache = await caches.open(CACHE);
        cache.put(request, fresh.clone()).catch(() => {});
      }
      return fresh;
    })());
    return;
  }
  // a file kept by mark; the live data and any other file are never intercepted
  if (KEPT_FILES.includes(url.pathname) && !url.search && !LOOPBACK_HOST.test(url.hostname)) {
    event.respondWith(keptFile(event, url.pathname));
  }
});

// The board's push is a declarative message (web_push 8030): browsers that
// know the format show it themselves and never run this listener; the rest
// hand the same JSON here, and it is shown the same way. An older board's
// {box, title} is read too, since the board sends it until it restarts. Each
// push carries the card that caused it, so two delayed pushes cannot both turn
// into whichever card is newest when the worker wakes. Old or malformed pushes
// still show a generic notification so the browser sees the event was handled.
// The notification is shown without navigate, so a tap still comes to
// notificationclick below.
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    // Show the words already delivered, with no network or window check first.
    // The server stops new sends after sign-out; an already queued title can
    // still arrive. Record the display result only after trying to show it.
    const began = Date.now();
    const note = () => ({ at: began, ms: Date.now() - began, status: 0 });
    let title = "facilitator";
    let box = "";
    try {
      const data = event.data?.json();
      const message = data?.web_push === 8030 ? data.notification : data;
      if (typeof message?.title === "string" && message.title.trim()) title = message.title;
      const card = data?.web_push === 8030 ? message?.data?.box : message?.box;
      if (typeof card === "string") box = card;
    } catch (error) {}
    try {
      await self.registration.showNotification(title, {
        tag: "facilitator-" + (box || "board"),
        data: { box, shown: Date.now() },
      });
    } catch (error) {
      await pushLogNote({ ...note(), outcome: "skipped", reason: "show-failed" }, true);
      throw error;
    }
    await pushLogNote({ ...note(), outcome: "shown" }, true);
  })());
});

// Eight random hex characters made for each tap. They go to the page in the
// message and in the opened address, so one tap can be followed from this
// worker's line to the page's own.
function tapId() {
  let bytes: ArrayLike<number>;
  try { bytes = crypto.getRandomValues(new Uint8Array(4)); }
  catch (error) { bytes = Array.from({ length: 4 }, () => Math.floor(Math.random() * 256)); }
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

const TAP_BOX = /^(?:[mt]?\d+(?:\.\d+)*|q)$/;

// How many windows this worker controls on the page, as the loop below sees them.
function tapWindows(windows: readonly WindowClient[]) {
  try { return windows.filter(client => new URL(client.url).pathname === "/m").length; }
  catch (error) { return 0; }
}

// What one tap did, kept and sent like a push's record. It is written after the
// tap has been acted on and never throws. The notification's own time is the
// one the push handler gave it, or the browser's if an older worker showed it.
async function tapNote(notification: Notification | null, tap: string, box: unknown, began: number, seen: TapSeen) {
  try {
    const shownAt = Number(notification?.data && notification.data.shown) || Number(notification?.timestamp) || 0;
    const record: PushLogRecord = {
      kind: "notifytap", at: began, tap,
      box: typeof box === "string" && box.length <= 32 && TAP_BOX.test(box) ? box : "",
      windows: seen.windows, route: seen.route, focus: seen.focus,
      ms: seen.ms == null ? Date.now() - began : seen.ms,
    };
    if (seen.route === "open") record.opened = seen.opened;
    if (shownAt > 0) record.age = pushLogWhole((Date.now() - shownAt) / 1000, 7776000);
    await pushLogNote(record, true);
  } catch (error) {}
}

// Start the durable write before window lookup or focus. The event keeps it
// alive independently of routing: neither storage nor upload holds up a tap.
// The received stage has no window fields because lookup has not happened yet.
async function tapReadyNote(tap: string, box: unknown, began: number, windows?: readonly WindowClient[]) {
  try {
    const record: PushLogRecord = {
      kind: "notifytapready", stage: windows ? "ready" : "received", tap,
      box: typeof box === "string" && box.length <= 32 && TAP_BOX.exec(box)?.[0] === box ? box : "",
      at: began,
    };
    if (windows) {
      const client = windows.find(client => new URL(client.url).pathname === "/m");
      record.windows = tapWindows(windows);
      record.visibility = client ? (client.visibilityState === "visible" ? "visible" : "hidden") : "none";
      record.focused = client ? (client.focused ? "yes" : "no") : "none";
    }
    await pushLogNote(record, true);
  } catch (error) {}
}

/* A tap on a notification the phone shows itself (iOS 18.4 and later, see the
   push listener) never runs notificationclick. It loads the address the board
   sent, /m?box=<card>, in the window the app is already in, which leaves a page
   behind the board, and the phone then takes a swipe from the left edge as "go
   back" and no longer opens the drawer. So a navigation to that address, with
   the page already open, is not loaded: the card is handed to the open page, as
   a tap handed it above, and the navigation is answered with 204, which the
   browser takes as "stay where you are".

   The 204 is given only once the page says over a port that it has the card. A
   page that cannot take it (the white screen, a page still loading, an older
   page that never replies) leaves the navigation to load as it always did, and
   so does an app with no page open. A page asleep in the background is handed
   the card all the same and answers when it wakes; the navigation waits for
   that, at most TAKE_MS.

   A page asked for the address it is already at is reloading, or being sent
   where it is, and the browser makes that load replace the page in its place
   with nothing added behind it, so it is left to load: the page's own reloads
   and the white screen's all go to the address the page is on. An address with
   a tap id is the worker's own openWindow below and is never handed over. */
const TAKE_MS = 4000;

// the card an address asks for, or null when it is not a notification's
function cardAsked(url: URL) {
  const box = url.searchParams.get("box");
  if (!box || url.searchParams.has("tap") || box.length > 32 || !TAP_BOX.test(box)) return null;
  return box;
}

// two addresses of the page, the same but for what follows the #
function sameAddress(a: string, b: string) {
  try {
    const first = new URL(a), second = new URL(b);
    return first.origin === second.origin && first.pathname === second.pathname && first.search === second.search;
  } catch (error) { return false; }
}

// Ask one page to take the card. True once it says it has, false when it says
// it will not or says nothing within TAKE_MS.
function handCard(client: WindowClient, box: string, tap: string) {
  return new Promise<boolean>(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => done(false), TAKE_MS);
    function done(taken: boolean) {
      clearTimeout(timer);
      channel.port1.close();
      resolve(taken);
    }
    channel.port1.onmessage = answer => done(answer.data === true);
    try { client.postMessage({ box, tap }, [channel.port2]); } catch (error) { done(false); }
  });
}

// The pages of the phone this worker controls are asked in turn, the one the
// browser says the navigation comes from first where it says, then the one in
// front and in focus, and the first to take the card ends it.
async function cardOrPage(event: FetchEvent, box: string) {
  const began = Date.now();
  let windows: readonly WindowClient[] = [];
  try { windows = await self.clients.matchAll({ type: "window" }); } catch (error) {}
  const open = windows.filter(client => { try { return new URL(client.url).pathname === "/m"; } catch (error) { return false; } });
  const from = event.clientId ? open.find(client => client.id === event.clientId) : undefined;
  if (from && sameAddress(from.url, event.request.url)) return openPage(event);
  const standing = (client: WindowClient) =>
    (client === from ? 4 : 0) + (client.focused ? 2 : 0) + (client.visibilityState === "visible" ? 1 : 0);
  const asked = open.filter(client => !sameAddress(client.url, event.request.url)).sort((a, b) => standing(b) - standing(a));
  if (!asked.length) return openPage(event);
  const tap = tapId();
  const seen: TapSeen = { windows: tapWindows(windows), route: "failed", focus: "none", opened: "rejected", ms: null };
  for (const client of asked) {
    if (!(await handCard(client, box, tap))) continue;
    seen.route = "message";
    event.waitUntil(tapNote(null, tap, box, began, seen));
    return new Response(null, { status: 204 });
  }
  event.waitUntil(tapNote(null, tap, box, began, seen));
  return openPage(event);
}

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const box = event.notification.data && event.notification.data.box;
  const began = Date.now();
  const tap = tapId();
  event.waitUntil(tapReadyNote(tap, box, began));
  const target = "/m" + (box ? "?box=" + encodeURIComponent(box) + "&tap=" + tap : "");
  event.waitUntil((async () => {
    // What was done, for the line the finally block keeps. "failed" stands until
    // the windows have been listed; "rejected" until a window has been opened.
    const seen: TapSeen = { windows: 0, route: "failed", focus: "none", opened: "rejected", ms: null };
    try {
      // Only a page controlled by this worker is known to have the matching
      // message listener. postMessage has no delivery acknowledgement, so a
      // loading or stale uncontrolled /m window could otherwise consume the
      // target silently and prevent the URL fallback below.
      const windows = await self.clients.matchAll({ type: "window" });
      seen.windows = tapWindows(windows);
      event.waitUntil(tapReadyNote(tap, box, began, windows));
      for (const client of windows) {
        if (new URL(client.url).pathname !== "/m") continue;
        try { await client.focus(); seen.focus = "ok"; } catch (error) { seen.focus = "rejected"; }
        try { client.postMessage({ box, tap }); seen.route = "message"; seen.ms = Date.now() - began; return; } catch (error) {}
      }
      seen.route = "open";
      try {
        seen.opened = (await self.clients.openWindow(target)) ? "client" : "null";
      } finally {
        seen.ms = Date.now() - began;
      }
    } finally {
      await tapNote(event.notification, tap, box, began, seen);
    }
  })());
});
