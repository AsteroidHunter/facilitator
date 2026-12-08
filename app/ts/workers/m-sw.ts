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
   Readings and commands always go straight to the server. A Mac that has said
   nothing at all for 8 seconds gets the down screen, and so does one that has
   started answering and then sends nothing for 8 seconds; one that keeps sending is
   waited for however slow the page is, since a slow page is still a page. Nothing is
   ever shown from the kept copy while the Mac has not answered. A changed page is
   forwarded in two parts, the curtain at its head first and the rest once it has all
   come (boardPage), and a page that is about to reload itself asks for the page first
   (pageGet), so its reload is answered at once from what the worker already has.

   The app's own code (the page and the shared scripts, sheets and the squid in
   KEPT_FILES) is kept between starts, each under the mark of its bytes, in the
   cache CODE_CACHE. Every answer to the page's open lists the mark the server
   holds each file under now, and a file is answered from its kept copy exactly
   when the copy carries that mark. A file whose mark has moved, or that was
   never kept, is asked of the server on that same start and waited for as long as
   bytes keep coming, and an older copy is never served in its place: the page runs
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
   screen m.html draws when the app is opened and the board has stayed unanswering
   across its tries (THE RULE FOR "THE BOARD IS DOWN"), with the same icon, words, typeface, sizes, colours and centring. The rules and the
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
   Each try asks the worker for the page this screen stands in for (pageReload),
   with the same time for its answer to start, and only a page that comes back
   reloads the screen into the app, so a broken page is never reloaded into over
   and over. The screen is also what is laid over a page's curtain when the Mac goes
   quiet in the middle of the page (DOWN_TAIL). */
const DOWN_STATUS = [502, 503, 504];
const FIRST_ANSWER_MS = 8000;
// A page open that FAILS (the request is lost: no answer and no status) is asked again on a fresh request
// before the down screen is given, since a phone right after the app wakes often loses one request on its
// own side while the board is up. The screen comes when OPEN_TRIES_MIN tries in a row have failed and the
// first try's ask to the latest failure spans OPEN_SPAN_MS, the waits between tries OPEN_GAPS_MS (after
// the first failed try, the second, and every one after). The same numbers as the page's own rule
// (DOWN_TRIES_MIN, DOWN_SPAN_MS, DOWN_GAPS_MS in 6-phone.ts, tests/phone-down-rule.test.cts); the 8
// seconds of silence above stay the one limit on the whole open, so a board that takes the connection
// and says nothing is given the screen at 8 seconds as before. An answer, whatever its status, ends it
const OPEN_TRIES_MIN = 3, OPEN_SPAN_MS = 3000;
const OPEN_GAPS_MS = [500, 1000, 1500];
/* the line m.html has after the curtain's script: the curtain (its sheet, markup and the script
   that draws its ball) is the head of the page, and boardPage forwards it as soon as it is whole */
const CURTAIN_END = "<!-- the curtain ends here -->";
const DOWN_WORDS = "Your board isn't answering";
const DOWN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m6.5 8 3.5 3.5m0-3.5-3.5 3.5m7.5-3.5 3.5 3.5m0-3.5-3.5 3.5"/><path d="M8.5 17c1-1.2 2.2-1.8 3.5-1.8s2.5.6 3.5 1.8"/></svg>';
const DOWN_RETRY = '<p class="retry" aria-live="off"><span class="spin" aria-hidden="true"></span>Trying again<span class="in"> in 3 seconds</span></p>';
const DOWN_MARKUP = '<div id="serverdown" role="alert"><div class="say"><p>' + DOWN_ICON + DOWN_WORDS + '</p>' + DOWN_RETRY + '</div></div>';
/* the page's first web font sheet, the one m.html asks for, so the words are in
   the same face; the worker answers it from the copy it keeps (FONTS) */
const DOWN_FONTS = "/fonts/board.css";
/* the screen in two parts: its sheet and its body (the markup and the script). the whole
   page below is the two with a head round them, and the two alone, put after the curtain
   of a page that went quiet part way, are the screen over it (DOWN_TAIL) */
const DOWN_STYLE = `<style>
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
  /* the card spinner's mark, frames and fade (card-tokens.css .cardspin, and the update
     panel's .up-spin): its four frames one after another, here 200ms each, so a whole
     turn is downRetry's TURN_MS. written out because this screen has no sheet */
  #serverdown .spin{opacity:0}
  #serverdown .spin::before{content:"|"; display:block; font:600 1em/1em var(--mono); text-align:center;
    animation:downturn .8s steps(1) infinite}
  @keyframes downturn{0%{content:"|"} 25%{content:"/"} 50%{content:"-"} 75%{content:"\\\\"}}
  #serverdown .in, #serverdown .spin{transition:opacity .26s cubic-bezier(.42,.06,.38,1)}
  #serverdown .trying .in{opacity:0}
  #serverdown .trying .spin{opacity:1}
  /* a screen that waits on the person or the connection, not on a count: no count, no spinner */
  #serverdown.still .in, #serverdown.still .spin{display:none}
  @media (prefers-reduced-motion: reduce){
    #serverdown .spin::before{animation:none}
    #serverdown .in, #serverdown .spin{transition:none}
  }
</style>`;
const DOWN_BODY = `${DOWN_MARKUP}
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
  // online. a try asks the worker for this same page, whole, with the same
  // time for its answer to start, and only a page that comes back is the app, so
  // only then does the screen reload into it, still saying Trying again, and the
  // reload is answered at once from what the worker has. the page's own words are
  // not waited for: the reload asks for them again
${downRetry}
${downWords}
${downOffline}
${pageReload}
  // what the screen says follows the connection: the phone's own words while it has none. the
  // element is not named screen: a const of that name in this script stands in the way of the
  // page's global, which the installed app's line above reads (screen.height)
  const downScreen = document.getElementById("serverdown");
  const face = () => downWords(downScreen, downOffline() ? "phone" : "board");
  face();
  addEventListener("online", face);
  addEventListener("offline", face);
  // the board is heard first on the Mac's own address too, where the worker keeps nothing and the
  // reload would otherwise be made at once into the same wait
  const retry = downRetry(document.querySelector("#serverdown .retry"), () => pageReload(undefined, true));
  retry.start();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) retry.now(); });
  addEventListener("online", () => retry.now());
  // a card from a notification's tap (the worker's TAKE_MS): the screen takes it by standing at the
  // card's address, so its reload into the app opens on that card and the tap leaves no page behind
  // it. under a page whose own script runs, that script takes it. the worker keeps listing the
  // screen at the address it was opened with, so the reload the screen makes at the card it has
  // taken is handed the card again: the screen says no to the card it already stands at, and that
  // reload loads. the entry's state is written as null: the page marks its own entry (history.state.phonePage,
  // by every update reload and by its spare page) and a reload keeps the mark, so the app the screen reloads
  // into would read the card's address as one it has already seen (addressSeen) and open on its last card
  if (typeof tapArrived !== "function" && navigator.serviceWorker)
    navigator.serviceWorker.addEventListener("message", e => {
      const box = e.data && e.data.box, port = e.ports && e.ports[0];
      if (typeof box !== "string" || !port) return;
      if (new URLSearchParams(location.search).get("box") === box) { port.postMessage(false); return; }
      try { history.replaceState(null, "", "/m?box=" + encodeURIComponent(box)); port.postMessage(true); }
      catch (error) { port.postMessage(false); }
    });
</script>`;
const DOWN_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#FFFFFF">
<title>facilitator</title>
${DOWN_STYLE}
</head>
<body class="down">
${DOWN_BODY}
</body>
</html>
`;
// a page put after has no body marked down by its own head, and the sheet shows the screen for the mark
const DOWN_TAIL = DOWN_STYLE + '\n<script>document.body.classList.add("down");</script>\n' + DOWN_BODY + "\n";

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

async function keepPage(bytes: Bytes, headers: Record<string, string>) {
  try { await (await caches.open(CODE_CACHE)).put(KEPT_PAGE, new Response(bytes, { headers })); } catch (error) {}
}

// What an open's 304 says about the files kept: the list it brought is held, and an
// answer with no list (or no page held to answer it with) takes the list away. Never
// decides what the open answers. A changed page of the board's (a 200 with its mark
// and its list) is not here: openPage holds its list itself and keeps the page once it
// has it whole (boardPage).
async function keepAnswer(answer: Response, held: Response | undefined) {
  let list: Map<string, string> | null = null;
  try {
    list = answer.status === 304 && held ? parseKeptList(answer.headers.get("x-phone-files")) : null;
  } catch (error) {}
  if (!list) return dropKeptList();
  await holdKeptList(list);
}

/* WHAT A DOWNLOAD MAY NOT DO IS GO QUIET. Once the Mac has started to answer, a body
   that sends nothing for QUIET_MS ends the wait, as a Mac that says nothing at all for
   FIRST_ANSWER_MS does: the same rule at the next step. A body that is still coming,
   however slowly, is waited for, since a slow page is still a page, and the watch starts
   again with every piece that arrives. quietly reads a body piece by piece under it. */
const QUIET_MS = FIRST_ANSWER_MS;
function quietly(answer: Response) {
  const reader = answer.body!.getReader();
  return {
    // the next piece of the body, or null when none came within QUIET_MS or the read failed
    async next(): Promise<ReadableStreamReadResult<Uint8Array> | null> {
      let timer: number | null = null;
      const quiet = new Promise<null>(resolve => { timer = setTimeout(resolve, QUIET_MS, null); });
      try {
        return await Promise.race([reader.read(), quiet]);
      } catch (error) {
        return null;
      } finally {
        clearTimeout(timer!);
      }
    },
    end() { reader.cancel().catch(() => {}); },
  };
}

const bytesOf = (text: string) => new TextEncoder().encode(text);

function joinBytes(parts: Uint8Array[]): Bytes {
  let size = 0;
  for (const part of parts) size += part.length;
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

// where needle first stands in hay, or -1
function findBytes(hay: Uint8Array, needle: Uint8Array): number {
  const last = hay.length - needle.length;
  search: for (let from = 0; from <= last; from++) {
    for (let k = 0; k < needle.length; k++) if (hay[from + k] !== needle[k]) continue search;
    return from;
  }
  return -1;
}

// a body whole, read under the silence watch; null when it went quiet or failed
async function wholeBody(answer: Response): Promise<Bytes | null> {
  if (!answer.body) return new Uint8Array(0);
  const body = quietly(answer), parts: Uint8Array[] = [];
  for (;;) {
    const piece = await body.next();
    if (piece === null) {
      body.end();
      return null;
    }
    if (piece.done) return joinBytes(parts);
    parts.push(piece.value);
  }
}

// How an answer travelled, which bytes in hand whole and plain no longer carry: a content-encoding
// or a content-length belongs to the bytes that were sent.
const TRAVEL_HEADERS = ["content-encoding", "content-length", "transfer-encoding"];

// What a page kept here, or held for the next open, carries of its answer: every header the board
// gave it (its type, its mark, its list, and the frame and policy headers that keep another site
// from framing the page or the password page), but how it travelled.
function pageHeaders(answer: Response): Record<string, string> {
  const headers: Record<string, string> = {};
  answer.headers.forEach((value, name) => {
    if (!TRAVEL_HEADERS.includes(name.toLowerCase())) headers[name.toLowerCase()] = value;
  });
  return headers;
}

/* A CHANGED PAGE, IN TWO PARTS. The curtain at the head of the page (the globe's markup and
   the script that draws its ball, as far as CURTAIN_END) is forwarded as soon as it has
   all come, so the phone has the globe to paint while the rest is still on its way, and
   the rest follows once it has all come, whole, since a page cut off in the middle of a
   tag or a script cannot be mended by what is added after it. A Mac that goes quiet
   before the curtain is whole gets the down screen as the whole page; one that goes
   quiet after it gets the down screen laid over the curtain (DOWN_TAIL). A page with no
   marker in it (one from before the curtain came first) is the one piece, whole or not
   at all. The page is kept for the next open once it is whole. */
async function boardPage(event: FetchEvent, answer: Response) {
  const body = quietly(answer), mark = bytesOf(CURTAIN_END);
  const parts: Uint8Array[] = [];
  let tail = new Uint8Array(0), total = 0, end = -1;
  while (end < 0) {
    const piece = await body.next();
    if (piece === null) {
      body.end();
      return downPage();
    }
    if (piece.done) break;
    const window = joinBytes([tail, piece.value]), at = findBytes(window, mark);
    if (at >= 0) end = total - tail.length + at + mark.length;
    parts.push(piece.value);
    total += piece.value.length;
    tail = window.slice(Math.max(0, window.length - (mark.length - 1)));
  }
  const headers = pageHeaders(answer);
  const first = joinBytes(parts);
  if (end < 0) {
    event.waitUntil(keepPage(first, headers));
    return new Response(first, { status: 200, headers });
  }
  const curtain = first.slice(0, end), rest: Uint8Array[] = [first.slice(end)];
  let finished: () => void = () => {}, gone = false;
  event.waitUntil(new Promise<void>(resolve => { finished = resolve; }));
  // the rest, once it is whole, and the screen for a Mac that went quiet in the middle of it
  async function follow(controller: ReadableStreamDefaultController<Uint8Array>) {
    try {
      for (;;) {
        const piece = await body.next();
        if (gone) return;
        if (piece === null) {
          body.end();
          controller.enqueue(bytesOf(DOWN_TAIL));
          controller.close();
          return;
        }
        if (piece.done) break;
        rest.push(piece.value);
      }
      const whole = joinBytes(rest);
      controller.enqueue(whole);
      controller.close();
      await keepPage(joinBytes([curtain, whole]), headers);
    } catch (error) {
      try { controller.error(error); } catch (again) {}
    } finally {
      finished();
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(curtain);
      follow(controller);
    },
    cancel() {
      gone = true;
      body.end();
    },
  });
  return new Response(stream, { status: 200, headers });
}

/* A PAGE THE PAGE FETCHED FIRST. A page that is going to reload itself (pageReload,
   below: onto new files, out of the white screen, after its sign-in ended) asks the
   worker for the page now, and reloads only when the worker has it whole. The worker
   asks the board exactly as an open does (with the mark of the page it holds), reads the
   answer whole under the silence watch, keeps what an open keeps (the page, the list of
   marks) and downloads every kept file whose copy is not the listed one. Then it holds
   the board's answer for the next open of that address, once: the reload is answered at
   once from it, with the globe in the first paint, where a reload that had to ask the
   board first was blank for the whole trip and the download.
   The held answer is the board's own answer to this session, seconds old, used once and
   gone after HELD_MS and with the worker. It is the sign-in page when the board turned
   the session away, so a signed-out phone is told so by the very reload that was the
   board's answer. The Mac's own address keeps nothing, so nothing is held there. */
const HELD_MS = 30000;
let given: HeldPage | null = null;

function giveOnce(url: string, page: PageAnswer) {
  if (given) clearTimeout(given.timer);
  const mine = { url, ...page, timer: setTimeout(() => { if (given === mine) given = null; }, HELD_MS) };
  given = mine;
}

// the held answer for an open of this address, taken: it is never given twice
function takeGiven(url: string): Response | null {
  const held = given;
  if (!held || !sameAddress(held.url, url)) return null;
  given = null;
  clearTimeout(held.timer);
  try {
    return new Response(held.bytes, { status: held.status, headers: held.headers });
  } catch (error) {
    return null;
  }
}

// a kept file the board listed, downloaded now under the silence watch and kept: true when it is
// in hand (or the board does not have it to give), false when the board did not answer
async function getFile(cache: Cache, path: string, signal: AbortSignal): Promise<boolean> {
  try {
    const answer = await quietFetch(new Request(self.location.origin + path, { cache: "no-store", credentials: "same-origin", signal }));
    if (DOWN_STATUS.includes(answer.status)) return false;
    if (answer.status === 200 && answer.headers.get("etag")) await cache.put(path, answer);
    return true;
  } catch (error) {
    return false;
  }
}

async function getPage(address: string): Promise<boolean> {
  let timer: number | null = null;
  const silence = new Promise<null>(resolve => { timer = setTimeout(resolve, FIRST_ANSWER_MS, null); });
  const stop = new AbortController();
  try {
    const held = await Promise.race([keptPage(), silence]);
    if (held === null) return false;
    const mark = held?.headers.get("etag");
    const answer = await Promise.race([
      fetch(new Request(address, { headers: held && mark ? { "If-None-Match": mark } : {}, cache: "no-store",
                                   credentials: "same-origin", redirect: "manual", signal: stop.signal })),
      silence,
    ]);
    if (answer === null || DOWN_STATUS.includes(answer.status)) return false;
    let page: PageAnswer | null = null;
    let list: Map<string, string> | null = null;
    if (answer.status === 304 && held) {
      list = parseKeptList(answer.headers.get("x-phone-files"));
      page = { status: 200, headers: pageHeaders(held), bytes: new Uint8Array(await held.clone().arrayBuffer()) };
    } else if (answer.status === 200 && answer.headers.get("etag") && (list = parseKeptList(answer.headers.get("x-phone-files")))) {
      const bytes = await wholeBody(answer);
      if (bytes === null) return false;
      page = { status: 200, headers: pageHeaders(answer), bytes };
      await keepPage(bytes, page.headers);
    } else {
      // not the page: the sign-in page, a refusal, anything else the board says. it is held as it is,
      // and takes the list away as an open's answer of it does
      await dropKeptList();
      if (answer.type !== "opaqueredirect" && ![0, 204, 205, 304].includes(answer.status)) {
        const bytes = await wholeBody(answer);
        if (bytes === null) return false;
        page = { status: answer.status, headers: pageHeaders(answer), bytes };
      }
    }
    if (list) {
      await holdKeptList(list);
      const cache = await caches.open(CODE_CACHE);
      const moved: string[] = [];
      for (const [path, listed] of list) {
        const have = await cache.match(path);
        if (!have || etagMark(have.headers.get("etag")) !== listed) moved.push(path);
      }
      if ((await Promise.all(moved.map(path => getFile(cache, path, stop.signal)))).includes(false)) return false;
    }
    if (page) giveOnce(address, page);
    return true;
  } catch (error) {
    return false;
  } finally {
    clearTimeout(timer!);
    stop.abort();
  }
}

// one fetch of a page at a time for an address: a second ask while one is out is given its answer
let getting: { address: string; run: Promise<boolean> } | null = null;
function pageGet(address: string): Promise<boolean> {
  if (getting && sameAddress(getting.address, address)) return getting.run;
  const mine = { address, run: getPage(address).finally(() => { if (getting === mine) getting = null; }) };
  getting = mine;
  return mine.run;
}

// A page's ask for the page (pageReload): answered at once that the worker has it in hand, and then,
// when the board has given the page, or has not. An address that is not the page's own, or that is the
// Mac's own, is nothing to fetch first: it is answered as given, for the page to reload as it always did.
async function answerPageGet(address: unknown, port: MessagePort) {
  let ok = true;
  try {
    const where = new URL(String(address));
    if (where.origin === self.location.origin && where.pathname === "/m" && !LOOPBACK_HOST.test(where.hostname)) {
      where.hash = "";
      ok = await pageGet(where.href);
    }
  } catch (error) {}
  port.postMessage({ kind: "get-page", ok });
}

// The page open, asked of the server every time. A request that has failed on
// every try (askOpen: at least OPEN_TRIES_MIN tries over OPEN_SPAN_MS; one lost request is not a
// board that is down), a proxy's 502, 503 or 504, or no answer at all within
// FIRST_ANSWER_MS gets the down screen; every other answer is passed on as it came, but for a changed page of the
// board's, which is forwarded in two parts and watched for silence (boardPage). The
// limit is on the answer starting; once it has, the body that follows is waited for
// for as long as bytes keep coming (QUIET_MS). The request is passed on exactly as the
// navigation made it (a signal would make it a script's fetch, which the board
// tells apart), so a request cut off here is left to settle on its own.
//
// With a kept page the open asks with the mark the copy is held by (the same
// address, query and all, as one fetch of its own, never from the HTTP cache). The
// board answers 304 when nothing in the page has changed, and then the kept page
// is the answer, as a 200; the same answer lists the marks of the files, which is
// what keptFile reads next. A 200 that carries a mark is a page that changed: it
// is the answer, loaded on this same start, and kept in place of the old one once
// it has come whole. A 200 with no mark (the sign-in page) or any other answer is
// passed on and keeps nothing, and as it brings no list it takes the list away
// (keepAnswer): the kept copies are not served again until an open brings one. The
// kept page is shown only on a 304: no answer, a failed request or a 502, 503 or 504 is
// the down screen, so an app that is signed out or cannot reach its board is told so,
// as it always was, and nothing is shown from the kept copy while the board has not
// answered. A Mac's own address (LOOPBACK_HOST) keeps nothing and asks as the
// navigation did.
//
// The page the page fetched first for its own reload (pageGet) is the answer to the
// open that follows it, once, and that open asks the board nothing.
//
// The one limit covers the Cache Storage calls of the open as well: a read of the
// kept page that never finishes is the down screen at the limit, and a write of
// the list that never finishes lets the answer through at the limit.
async function askOpen(make: (n: number) => Request, silence: Promise<null>): Promise<Response | null> {
  const began = Date.now();
  for (let fails = 0; ; ) {
    try {
      return await Promise.race([fetch(make(fails)), silence]);
    } catch (error) {
      fails++;
      if (fails >= OPEN_TRIES_MIN && Date.now() - began >= OPEN_SPAN_MS) throw error;
      const wait = new Promise<false>(resolve => { setTimeout(resolve, OPEN_GAPS_MS[Math.min(fails, OPEN_GAPS_MS.length) - 1], false); });
      if ((await Promise.race([wait, silence])) === null) return null;
    }
  }
}

async function openPage(event: FetchEvent) {
  const request = event.request;
  const keeping = !LOOPBACK_HOST.test(new URL(request.url).hostname);
  const heldAnswer = keeping ? takeGiven(request.url) : null;
  if (heldAnswer) return heldAnswer;
  let timer: number | null = null;
  const silence = new Promise<null>(resolve => { timer = setTimeout(resolve, FIRST_ANSWER_MS, null); });
  try {
    let held: Response | undefined;
    let answer: Response | null;
    try {
      const read = keeping ? await Promise.race([keptPage(), silence]) : undefined;
      if (read === null) return downPage();
      held = read;
      const mark = held?.headers.get("etag");
      const asked = held && mark
        ? new Request(request.url, { headers: { "If-None-Match": mark }, cache: "no-store", credentials: "same-origin", redirect: "manual" })
        : request;
      // the first try is the request as it came; a try after a failed one is a copy of it, which the
      // browser asks afresh (a failed connection is not reused for it)
      answer = await askOpen(n => (n === 0 || typeof asked.clone !== "function" ? asked : asked.clone()), silence);
    } catch (error) {
      return downPage();
    }
    if (answer === null || DOWN_STATUS.includes(answer.status)) return downPage();
    if (!keeping) return answer;
    // a changed page of the board's: its list is held, and the page goes out in two parts
    const list = answer.status === 200 && answer.body && answer.headers.get("etag") ? parseKeptList(answer.headers.get("x-phone-files")) : null;
    if (list) {
      try { await Promise.race([holdKeptList(list), silence]); } catch (error) {}
      return await boardPage(event, answer);
    }
    // what is kept never decides what the page open answers: a failure in it leaves the answer as it came
    try { await Promise.race([keepAnswer(answer, held), silence]); } catch (error) {}
    return answer.status === 304 && held ? held : answer;
  } finally {
    clearTimeout(timer!);
  }
}

// A download under the silence watch: its answer must start within FIRST_ANSWER_MS and its
// body must not go quiet for QUIET_MS, and it is handed on whole, as plain bytes. One that goes
// quiet fails, as a download that fails does, and an older copy never stands in for it.
async function quietFetch(request: Request): Promise<Response> {
  const stop = new AbortController();
  let timer: number | null = null;
  const silence = new Promise<null>(resolve => { timer = setTimeout(resolve, FIRST_ANSWER_MS, null); });
  let answer: Response | null;
  try {
    answer = await Promise.race([fetch(request, { signal: stop.signal }), silence]);
  } finally {
    clearTimeout(timer!);
  }
  if (answer === null) {
    stop.abort();
    throw new TypeError("the board did not answer");
  }
  if (!answer.body) return answer;
  const bytes = await wholeBody(answer);
  if (bytes === null) {
    stop.abort();
    throw new TypeError("the board went quiet");
  }
  const headers = new Headers(answer.headers);
  for (const name of TRAVEL_HEADERS) headers.delete(name);
  return new Response(bytes, { status: answer.status, statusText: answer.statusText, headers });
}

// A kept file: from the copy when its mark is the one the board listed with this
// start's open, otherwise from the board, for as long as bytes keep coming (quietFetch), and
// kept. An older copy is never the answer, not even when the download fails or goes quiet,
// which is the browser's failure to report as if the worker were not here. No list at all (a
// page loaded before this worker took over) is every file asked of the board.
async function keptFile(event: FetchEvent, path: string) {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CODE_CACHE);
    const mark = (await currentKeptList())?.get(path);
    const have = mark ? await cache.match(path) : undefined;
    if (have && mark && etagMark(have.headers.get("etag")) === mark) return have;
  } catch (error) {}
  const fresh = await quietFetch(event.request);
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
/* THE PAGE'S OWN RELOAD, FETCH FIRST. Never run in the worker: the down screen above
   carries its source, and m.html runs a copy of it, which tests/phone-page-reload.test.cts
   holds to being the same text.

   A page that reloads itself (onto new files, out of the white screen, after its sign-in
   ended) used to be blank from the moment the reload began until the new page's first
   paint: the trip to the board and the start of the download. So it asks its worker for the
   page first (pageGet), and reloads only when the worker has it from the board, whole, with
   every file of it. The reload is then answered at once, and the screen stands on its own
   words until then. The answer is true once the page has been reloaded, or was no longer
   wanted (still() says so), and false when the board did not give the page: the caller's
   screen then says so and asks again, and a page never reloads into a wait. A page with
   no worker to ask, or one from before this, asks the board itself with a fetch and reloads
   once the board has answered. The Mac's own address reaches the board with no network
   and the worker keeps nothing there, so it reloads as it always did, unless the caller
   (the white screen, the page that did not start) says the board is to be heard first. */
function pageReload(still?: () => boolean, hearFirst?: boolean): Promise<boolean>{
  const reload = () => { if (!still || still()) location.reload(); return true; };
  const here = /^(localhost|127\.[\d.]+|\[::1\])$/.test(location.hostname);
  if (here && !hearFirst) return Promise.resolve(reload());
  const worker = here ? null : navigator.serviceWorker?.controller;
  // the worker's word: true or false once it has the board's answer, null when it said nothing
  // within 3 seconds of being asked (no worker that knows to ask for a page); it watches the board itself
  const ask = () => new Promise<boolean | null>(resolve => {
    const channel = new MessageChannel();
    let timer = setTimeout(() => finish(null), 3000);
    const finish = (said: boolean | null) => { clearTimeout(timer); channel.port1.close(); resolve(said); };
    channel.port1.onmessage = event => {
      if (event.data?.ok !== undefined) return finish(!!event.data.ok);
      clearTimeout(timer);
      timer = setTimeout(() => finish(false), 60000);
    };
    try { worker!.postMessage({ kind: "get-page", url: location.href }, [channel.port2]); } catch (error) { finish(null); }
  });
  return (async () => {
    const got = worker ? await ask() : null;
    if (got !== null) return got ? reload() : false;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 8000);
    try {
      const answer = await fetch(location.href, { cache: "no-store", signal: stop.signal });
      return answer.ok ? reload() : false;
    } catch (error) {
      return false;
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  })();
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
  // A page that is about to reload itself asks for the page first (pageReload): it is told at once
  // that the worker has taken the ask, and then whether the board gave the page
  if (event.data?.kind === "get-page" && event.ports?.[0]) {
    event.ports[0].postMessage({ kind: "get-page", asked: true });
    event.waitUntil(answerPageGet(event.data.url, event.ports[0]));
  }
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

   The page says over a port that it has the card. A page asleep in the
   background is handed the card all the same and answers when it wakes; the
   navigation waits for that, at most TAKE_MS. A page that has not answered by
   then still holds the card, and takes it when it runs (a page still loading
   gets it once parsed; the white screen stands at the card's address, so its
   reload into the app opens on it), so the navigation is answered 204 too:
   loading the address would put the page behind the new one for good, since no
   page can take an entry out of the window's history. Only a page that says no,
   or an app with no page open, leaves the navigation to load as it always did.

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
// it will not or could not be told, null when it was told and said nothing
// within TAKE_MS.
function handCard(client: WindowClient, box: string, tap: string) {
  return new Promise<boolean | null>(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => done(null), TAKE_MS);
    function done(taken: boolean | null) {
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
// front and in focus, and the first to take the card ends it. When none has
// taken it but one was told and has not answered, the navigation stays where it
// is all the same (its line says "message", in TAKE_MS or more).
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
  let holding = false;
  for (const client of asked) {
    const taken = await handCard(client, box, tap);
    if (taken !== false) holding = true;
    if (taken) break;
  }
  if (holding) {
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
