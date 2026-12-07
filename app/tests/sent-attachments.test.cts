// What a sent bubble that has no answer yet shows for its files, with no
// browser and no board: the real card-logic.js and card-markdown.js run in a
// sandbox over a small stand-in dom that keeps each element's tag, classes and
// attributes, and the sheet is read as text. three things are checked, each
// failing on the code before: the bubble lays its pictures and videos over its
// words whichever page sent them, it prints no file name under a player, and a
// file picked on the page shows its picture from the bubble's first draw, the
// send's flying copy included: a picture its own file, a video the frame its
// tray square drew. how it looks on screen is not claimed here; the recordings
// say that. every file and message below is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const DESKTOP = readFileSync(path.join(ROOT, "index.html"), "utf8");
const TOKENS = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const markdown: CardMarkdownApi = require("../card-markdown.js");

const PICTURE = "/uploads/1791398534302337010-garden.jpg";
const SECOND = "/uploads/1791398534302337011-porch.png";
const VIDEO = "/uploads/1791398534302337012-clip.mov";
const WORDS = "Here is the one from this morning";

// ---- the stand-in dom ---------------------------------------------------------
const VOID = new Set(["br", "img", "hr", "input", "source", "wbr"]);
const ENTITIES: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };
function textNode(text: string) {
  const node: SentAttachmentsText = { nodeType: 3, textContent: text, parentNode: null,
    remove() { const p = node.parentNode; if (p) { p.childNodes.splice(p.childNodes.indexOf(node), 1); node.parentNode = null; } } };
  return node;
}
function styleOf() {
  const style: SentAttachmentsStyle = {
    setProperty(name, value) { style[name] = String(value); },
    getPropertyValue(name) { return style[name] || ""; },
    removeProperty(name) { delete style[name]; },
  };
  return style;
}
function element(tag: string) {
  const attrs = new Map<string, string>(), classes = new Set<string>(), kids: SentAttachmentsNode[] = [], listeners: Record<string, SentAttachmentsListener[]> = {};
  let markup = "";
  const el: SentAttachmentsElement = {
    tagName: String(tag).toUpperCase(), nodeType: 1, parentNode: null, dataset: {}, style: styleOf(), childNodes: kids,
    get parentElement() { return el.parentNode; },
    get isConnected() { let at: SentAttachmentsElement = el; while (at.parentNode) at = at.parentNode; return at.tagName === "BODY"; },
    get children() { return kids.filter(k => k.nodeType === 1); },
    get className() { return [...classes].join(" "); },
    set className(value) { classes.clear(); for (const c of String(value).split(/\s+/).filter(Boolean)) classes.add(c); },
    classList: {
      add: (...n) => n.forEach(c => classes.add(c)), remove: (...n) => n.forEach(c => classes.delete(c)),
      contains: c => classes.has(c),
      toggle: (c, on) => { const want = on === undefined ? !classes.has(c) : !!on; if (want) classes.add(c); else classes.delete(c); return want; },
    },
    setAttribute(name, value) { if (name === "class") el.className = value; else attrs.set(name, String(value)); },
    getAttribute(name) { return name === "class" ? el.className : attrs.has(name) ? attrs.get(name)! : null; },
    hasAttribute: name => attrs.has(name),
    removeAttribute: name => { attrs.delete(name); },
    appendChild(kid) { if (kid.parentNode) kid.remove(); kids.push(kid); kid.parentNode = el; return kid; },
    append: (...added) => added.forEach(kid => el.appendChild(kid)),
    insertBefore(kid, ref) {
      if (kid.parentNode) kid.remove();
      const at = kids.indexOf(ref);
      kids.splice(at < 0 ? kids.length : at, 0, kid);
      kid.parentNode = el;
      return kid;
    },
    remove() { const p = el.parentNode; if (p) { p.childNodes.splice(p.childNodes.indexOf(el), 1); el.parentNode = null; } },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter(f => f !== fn); },
    fire(type) { for (const fn of [...(listeners[type] || [])]) fn({ type, target: el }); },
    listening: type => (listeners[type] || []).length,
    get innerHTML() { return markup; },
    set innerHTML(html) { for (const kid of kids) kid.parentNode = null; kids.length = 0; markup = String(html); build(el, markup); },
    get textContent() { return kids.map(k => k.textContent).join(""); },
    set textContent(text) { kids.length = 0; el.appendChild(textNode(String(text))); },
    querySelectorAll: selector => all(el).filter(node => matches(node, selector)),
    querySelector: selector => all(el).find(node => matches(node, selector)) || null,
    closest(selector) { for (let at: SentAttachmentsElement | null = el; at; at = at.parentNode) if (at.nodeType === 1 && matches(at, selector)) return at; return null; },
    cloneNode(deep) {
      const copy = element(tag);
      for (const [name, value] of attrs) copy.setAttribute(name, value);
      copy.className = el.className;
      Object.assign(copy.dataset, el.dataset);
      if (deep) for (const kid of kids) copy.appendChild(kid.nodeType === 3 ? textNode(kid.textContent) : kid.cloneNode(true));
      return copy;
    },
  };
  if (el.tagName === "VIDEO") Object.assign(el, { readyState: 0, currentTime: 0, videoWidth: 0, videoHeight: 0 });
  if (el.tagName === "CANVAS") Object.assign(el, {
    width: 300, height: 150, drawn: [],
    getContext: () => ({ drawImage: (source, x, y, w, h) => el.drawn!.push({ source, w, h }) }),
    toBlob: (done, type, quality) => done({ type, quality, width: el.width, height: el.height }),
  } satisfies SentAttachmentsCanvasParts);
  return el;
}
function all(node: SentAttachmentsElement): SentAttachmentsElement[] {
  const out = [];
  for (const kid of node.children) out.push(kid, ...all(kid));
  return out;
}
// tags, classes, an attribute that is present, and a node under another
function matchesOne(node: SentAttachmentsElement, part: string) {
  if (part === "*") return true;
  const wanted = [...part.matchAll(/\[([\w-]+)\]/g)].map(m => m[1]);
  const [tag, ...cls] = part.replace(/\[[^\]]*\]/g, "").split(".");
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  return cls.every(c => node.classList.contains(c)) && wanted.every(name => node.getAttribute(name) !== null);
}
function matches(node: SentAttachmentsElement, selector: string) {
  return selector.split(",").map(s => s.trim()).some(part => {
    const chain = part.split(/\s+/);
    if (!matchesOne(node, chain.pop()!)) return false;
    let at = node.parentNode;
    for (let i = chain.length - 1; i >= 0; i--) {
      while (at && !matchesOne(at, chain[i])) at = at.parentNode;
      if (!at) return false;
      at = at.parentNode;
    }
    return true;
  });
}
// the tags of an html string, nested as written, with their attributes, and the
// text between them as text nodes
function build(parent: SentAttachmentsElement, html: string) {
  const stack = [parent];
  const tags = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let last = 0;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    if (m.index > last) stack.at(-1)!.appendChild(textNode(html.slice(last, m.index)));
    last = tags.lastIndex;
    const [, closing, tag, attrs, selfClosing] = m;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const node = element(tag);
    for (const a of attrs.matchAll(/([\w-]+)(?:\s*=\s*"([^"]*)")?/g))
      node.setAttribute(a[1], (a[2] || "").replace(/&amp;|&quot;|&#39;|&lt;|&gt;/g, e => ENTITIES[e]));
    stack.at(-1)!.appendChild(node);
    if (!selfClosing && !VOID.has(tag.toLowerCase())) stack.push(node);
  }
  if (last < html.length) stack.at(-1)!.appendChild(textNode(html.slice(last)));
}

// ---- the sandbox ------------------------------------------------------------------
// the shipped card-logic.js, and the desktop's own deskMessage beside it. object
// urls are numbered and every one let go is kept, and a picture decodes at once,
// 1600 by 1200
function sandbox() {
  const body = element("body");
  const urls: { made: number; revoked: string[] } = { made: 0, revoked: [] };
  const context = vm.createContext({
    console, Promise, Date, AbortSignal, crypto: require("node:crypto").webcrypto,
    CardMarkdown: markdown,
    document: { body, createElement: element, querySelectorAll: s => body.querySelectorAll(s), querySelector: s => body.querySelector(s) },
    URL: { createObjectURL: () => "blob:invented-" + (++urls.made), revokeObjectURL: url => urls.revoked.push(url) },
    Image: function Image() {
      const img = element("img");
      img.naturalWidth = 0;
      img.decode = () => { Object.assign(img, { naturalWidth: 1600, naturalHeight: 1200 }); return Promise.resolve(); };
      return img;
    },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => 0, matchMedia: () => ({ matches: false }),
  } satisfies SentAttachmentsGlobals) as SentAttachmentsContext;
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const at = DESKTOP.indexOf("function deskMessage(");
  assert.ok(at >= 0, "the desktop's message no longer has its own function");
  vm.runInContext(DESKTOP.slice(at, DESKTOP.indexOf("\n}\n", at) + 2), context, { filename: "index.html" });
  context.read = name => vm.runInContext(name, context);
  return { context, body, urls };
}
// a panel the way answeredPanel builds one, sent (a bubble at the card's foot)
// or not (the panel over the answer), standing in the page
function panelIn(s: SentAttachmentsSandbox, sent: boolean) {
  const panel = element("div");
  panel.className = sent ? "answered sent" : "answered kept";
  const clip = element("div"); clip.className = "answclip";
  const stack = element("div"); stack.className = "answstack";
  clip.appendChild(stack); panel.appendChild(clip); s.body.appendChild(panel);
  return panel;
}
function draw(s: SentAttachmentsSandbox, sent: boolean, text: string) {
  const panel = panelIn(s, sent);
  s.context.stackAnswered(panel, [{ text }]);
  return panel;
}
// what the panel's message shows, in the order it stands: picture, video and
// words, each run of one kind said once. a file's name is not words
function kinds(panel: SentAttachmentsElement) {
  const out: string[] = [];
  const walk: (node: SentAttachmentsElement) => void = node => {
    for (const kid of node.childNodes) {
      if (kid.nodeType === 3) {
        if (kid.textContent.trim() && !(kid.parentNode && kid.parentNode.closest(".attachment-name"))) out.push("words");
      } else if (kid.tagName === "IMG") out.push("picture");
      else if (kid.tagName === "VIDEO") out.push("video");
      else walk(kid);
    }
  };
  walk(panel.querySelector(".answmsg")!);
  return out.filter((kind, i) => kind !== out[i - 1]);
}
const done = (...urls: string[]) => ({ trayItems: urls.map(url => ({ state: "done", url, kind: /\.(jpg|png)$/.test(url) ? "image" : "video" })) });

// ---- 1. one order for words and files ----------------------------------------------------
test("a sent bubble lays a picture and a video over the words, whichever page sent them", () => {
  const s = sandbox();
  for (const [file, kind] of [[PICTURE, "picture"], [VIDEO, "video"]]) {
    const mac = s.context.deskMessage(done(file), WORDS);
    const phone = s.context.trayMessage(done(file), WORDS);
    assert.equal(mac, WORDS + "\n" + file, "the desktop's message is not what it always sent");
    for (const [page, text] of [["the Mac", mac], ["the phone", phone]]) {
      const bubble = draw(s, true, text);
      assert.deepEqual(kinds(bubble), [kind, "words"], `${page}: a sent ${kind} does not stand over the words`);
      // what the message holds is what was sent, so the board and the bubble
      // still match it word for word
      assert.equal(bubble.querySelector(".answmsg")!.dataset.text, text, `${page}: the bubble's message is not the words sent`);
    }
    // the panel over the answer draws a message as it was sent: its look is not changed
    assert.deepEqual(kinds(draw(s, false, mac)), ["words", kind], `the panel over the answer laid the Mac's ${kind} out again`);
  }
});

test("the Mac's pictures stand as the card's grid, then the video, then the words, as the phone's do", () => {
  const s = sandbox();
  const mac = s.context.deskMessage(done(PICTURE, SECOND, VIDEO), WORDS);
  const phone = s.context.trayMessage(done(PICTURE, SECOND, VIDEO), WORDS);
  assert.equal(s.context.sentOrder(mac), phone, "the Mac's message is not laid out as the phone sends one");
  assert.equal(s.context.sentOrder(phone), phone, "the phone's message was laid out again");
  const bubble = draw(s, true, mac);
  assert.deepEqual(kinds(bubble), ["picture", "video", "words"]);
  assert.match(bubble.querySelector(".answmsg")!.innerHTML, /<span class="shotgrid" data-n="2">/, "the two pictures are not the card's grid");
});

test("only a line of nothing but uploaded files moves; words, links and code stay where they are", () => {
  const { context } = sandbox();
  const keep = [
    "Just words, no file at all",
    "See " + PICTURE + " for the garden",            // an address inside a sentence
    "![the garden](" + PICTURE + ")\n" + WORDS,       // a picture written as markdown
    "```\n" + PICTURE + "\n```\n" + WORDS,             // an address in a fenced block
    WORDS + "\n/uploads/\nthe end",                   // not a file's address
  ];
  for (const text of keep) assert.equal(context.sentOrder(text), text, "moved: " + JSON.stringify(text));
  // the words keep their own lines, indents and blank lines; only the blank
  // lines left at their ends by the files going are taken off
  const words = "First line\n\n    an indented line\nlast line";
  assert.equal(context.sentOrder(words + "\n" + VIDEO + "\n"), VIDEO + "\n\n" + words);
  assert.equal(context.sentOrder(VIDEO), VIDEO);
});

// ---- 2. no file name in a sent bubble ----------------------------------------------------
test("a sent bubble prints no name under a player; the panel over the answer and a document keep theirs", () => {
  // the sheet's rules that take a name away, read as text
  const hiding = [...TOKENS.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, selector, body]) => /attachment-name/.test(selector) && /display\s*:\s*none/.test(body))
    .flatMap(([, selector]) => selector.split(",").map(one => one.trim()));
  assert.ok(hiding.length, "nothing in the sheet takes a file's name away");
  for (const selector of hiding) assert.match(selector, /^\.answered\.sent /, `a name is taken away outside a sent bubble: ${selector}`);
  const hidden: (node: SentAttachmentsElement) => boolean = node => hiding.some(selector => matches(node, selector));
  const s = sandbox();
  const audio = "/uploads/1791398534302337013-memo.wav", pdf = "/uploads/1791398534302337014-report.pdf";
  for (const [file, kind] of [[VIDEO, "video"], [audio, "audio"], [pdf, "document"]]) {
    const text = WORDS + "\n" + file;
    const bubble = draw(s, true, text), panel = draw(s, false, text);
    const name = bubble.querySelector(".attachment-name");
    assert.ok(name, `${kind}: the renderer drew no name to take away`);
    if (kind === "document") assert.equal(hidden(name), false, "a document's name, its link, is taken away");
    else assert.equal(hidden(name), true, `${kind}: the sent bubble still prints the file's name`);
    assert.equal(hidden(panel.querySelector(".attachment-name")!), false, `${kind}: the panel over the answer lost the name`);
  }
});

// ---- 3. what the bubble shows of a file picked on the page ---------------------------------
// a picture or a video picked into the tray, as trayAdd makes one, and the
// square's own picture or player
function picked(s: SentAttachmentsSandbox, kind = "video") {
  const sq = element("div"), face = element("div"), veil = element("span"), arc = element("circle");
  face.appendChild(veil);
  const it: SentAttachmentsTrayItem = { key: "op-1", file: {}, name: kind === "video" ? "clip.mov" : "garden.jpg", kind, ext: "X", total: 5587872,
    sent: 0, tries: 1, measured: false, urls: [], state: "up", sq, face, veil, arc };
  s.context.trayPreview(it);
  const pic = face.querySelector(kind === "video" ? "video" : "img");
  assert.ok(pic, "the square has no " + (kind === "video" ? "player" : "picture"));
  return { it, pic, el: { trayItems: [it], tick() {}, trayHold: null } };
}
// the square has drawn its picture: a video's player its frame, a picture its file
function drawnSquare({ pic, it }: ReturnType<typeof picked>, width = 1080, height = 1920) {
  if (it.kind === "video") { Object.assign(pic, { videoWidth: width, videoHeight: height, readyState: 2 }); pic.fire("loadeddata"); }
  else pic.onload!();
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("what the square drew is kept once it has drawn it, out of the urls the tray lets go", async () => {
  const s = sandbox();
  const video = picked(s, "video");
  assert.match(video.pic.src!, new RegExp("#t=" + s.context.read("TRAY_STILL_AT") + "$"), "the square's player is not sent to the still's frame");
  drawnSquare(video);
  const picture = picked(s, "image");
  drawnSquare(picture);
  await settle();
  assert.ok(video.it.still, "no still was made from the square's frame");
  assert.deepEqual([video.it.still.width, video.it.still.height], [1080, 1920], "the video's still is not in the video's shape");
  assert.ok(picture.it.still, "nothing was kept of the picture's file");
  assert.deepEqual([picture.it.still.width, picture.it.still.height], [1600, 1200], "the picture is not kept at its own size");
  for (const { it } of [video, picture]) {
    assert.ok(!it.urls.includes(it.still!.url), it.kind + ": what was kept is among the urls the tray lets go when the square leaves");
    assert.ok(it.sq.classList.contains("drawn"), it.kind + ": the square no longer wears its picture");
  }
});

test("a file picked on the page shows its picture from the bubble's first draw, and so does the flying copy", async () => {
  const s = sandbox();
  const video = picked(s, "video"), picture = picked(s, "image");
  drawnSquare(video); drawnSquare(picture);
  await settle();
  s.context.trayLanded(video.el, video.it, 200, { url: VIDEO });
  s.context.trayLanded(picture.el, picture.it, 200, { url: PICTURE });
  // the sends: each bubble is drawn in the press's own task, before any frame
  const player = draw(s, true, s.context.trayMessage(video.el, WORDS)).querySelector("video")!;
  assert.equal(player.getAttribute("poster"), video.it.still!.url, "the bubble's player has nothing to show until the board sends the file");
  assert.equal(player.style.aspectRatio, "1080 / 1920", "the bubble's player does not stand in the video's shape");
  const shot = draw(s, true, s.context.trayMessage(picture.el, WORDS)).querySelector("img")!;
  assert.equal(shot.getAttribute("srcset"), picture.it.still!.url + " 1x", "the bubble's picture waits for the board's copy");
  assert.equal(shot.getAttribute("src"), PICTURE, "the picture's address is no longer the board's, which the link menu reads");
  for (const [node, attribute] of [[player, "poster"], [shot, "srcset"]] as const) {
    const copy = s.context.sentSnapshot(node.closest(".answered"));
    assert.equal(copy.querySelector(node.tagName.toLowerCase()).getAttribute(attribute), node.getAttribute(attribute),
      "the flight's copy flies with the " + node.tagName.toLowerCase() + "'s place empty");
  }
  // the panel over the answer is drawn as it always was
  assert.equal(draw(s, false, VIDEO).querySelector("video")!.getAttribute("poster"), null, "the panel over the answer was given the still");
  assert.equal(draw(s, false, PICTURE).querySelector("img")!.getAttribute("srcset"), null, "the panel over the answer was given the file");
});

test("a send pressed before the square had its picture wears it the moment it is kept", async () => {
  const s = sandbox();
  const video = picked(s, "video"), picture = picked(s, "image");
  s.context.trayLanded(video.el, video.it, 200, { url: VIDEO });
  s.context.trayLanded(picture.el, picture.it, 200, { url: PICTURE });
  const player = draw(s, true, s.context.trayMessage(video.el, WORDS)).querySelector("video")!;
  const shot = draw(s, true, s.context.trayMessage(picture.el, WORDS)).querySelector("img")!;
  assert.equal(player.getAttribute("poster"), null);
  assert.equal(shot.getAttribute("srcset"), null);
  drawnSquare(video, 1920, 1080); drawnSquare(picture);
  await settle();
  assert.equal(player.getAttribute("poster"), video.it.still!.url, "the standing bubble's player did not take the still");
  assert.equal(player.style.aspectRatio, "1920 / 1080");
  assert.equal(shot.getAttribute("srcset"), picture.it.still!.url + " 1x", "the standing bubble's picture did not take the file");
});

test("a sent player with no still on this page is sent to the square's frame once it knows the file, so WebKit draws one", () => {
  const s = sandbox();
  const at = s.context.read("TRAY_STILL_AT");
  // a bubble drawn after a reload, or sent from the other page: no still here
  const video = draw(s, true, VIDEO + "\n\n" + WORDS).querySelector("video")!;
  assert.equal(video.getAttribute("poster"), null);
  Object.assign(video, { readyState: 1 });
  video.fire("loadedmetadata");
  assert.equal(video.currentTime, at, "a player that has only the file's metadata is left with nothing to draw");
  // one that already has its frame is left where it is
  const ready = draw(s, true, VIDEO).querySelector("video")!;
  Object.assign(ready, { readyState: 2 });
  ready.fire("loadedmetadata");
  assert.equal(ready.currentTime, 0);
  // and the panel over the answer is not touched
  const panel = draw(s, false, VIDEO).querySelector("video")!;
  assert.equal(panel.listening("loadedmetadata"), 0, "the panel over the answer was changed");
});

// ---- 4. the microphone on a dictated message with files ------------------------------------
// a message sent with dictated words in it wears the microphone before the
// first of its written words, never before a file: one that starts with a
// picture or a video shows the file as any message does and the microphone
// before the first word after it, and one with no written words wears none.
// the sheet draws the microphone on the mark the page puts there (.answvia),
// so the file's own line holds nothing but the file. the robot of an agent's
// message is not this test's
function drawAs(s: SentAttachmentsSandbox, sent: boolean, text: string, extra: Record<string, unknown> = { via: "dictation" }) {
  const panel = panelIn(s, sent);
  s.context.stackAnswered(panel, [{ text, ...extra }]);
  return panel;
}
// the message in the order it stands, the microphone among the rest: picture,
// video, a document's name, words and the microphone, each run of a kind said
// once. a file's name is not words
function withMark(panel: SentAttachmentsElement) {
  const out: string[] = [];
  const walk: (node: SentAttachmentsElement) => void = node => {
    for (const kid of node.childNodes) {
      if (kid.nodeType === 3) {
        if (kid.textContent.trim() && !(kid.parentNode && kid.parentNode.closest(".attachment"))) out.push("words");
      } else if (kid.classList.contains("answvia")) out.push("mic");
      else if (kid.tagName === "IMG") out.push("picture");
      else if (kid.tagName === "VIDEO") out.push("video");
      else if (kid.classList.contains("attachment-document")) out.push("document");
      else walk(kid);
    }
  };
  walk(panel.querySelector(".answmsg")!);
  return out.filter((kind, i) => kind !== out[i - 1]);
}
// the microphone stands right before the words: the node after it in its own
// line opens with the first written word, and no file shares its line
function markBeforeWords(panel: SentAttachmentsElement, first: string) {
  const marks = panel.querySelectorAll(".answvia");
  assert.equal(marks.length, 1, "the message does not wear one microphone");
  const mark = marks[0], line = mark.parentNode!;
  const next = line.childNodes[line.childNodes.indexOf(mark) + 1];
  assert.ok(next, "nothing stands after the microphone");
  const text = next.textContent;
  assert.ok(text.trimStart().startsWith(first), `the microphone stands before ${JSON.stringify(text.slice(0, 30))}, not the first word`);
  assert.equal(line.querySelectorAll("img, video, audio").length + line.querySelectorAll(".attachment").length, 0,
    "the microphone shares its line with a file");
}

test("a dictated message wears the microphone before its first written word, never before a file", () => {
  const s = sandbox();
  const first = WORDS.split(" ")[0];
  for (const [file, kind] of [[VIDEO, "video"], [PICTURE, "picture"]]) {
    const mac = s.context.deskMessage(done(file), WORDS);
    const phone = s.context.trayMessage(done(file), WORDS);
    // the sent bubble lays the file over the words whichever page sent it
    for (const [page, text] of [["the Mac", mac], ["the phone", phone]]) {
      const bubble = drawAs(s, true, text);
      assert.deepEqual(withMark(bubble), [kind, "mic", "words"], `${page}: the sent ${kind} does not stand over the microphone and the words`);
      markBeforeWords(bubble, first);
    }
    // the panel over the answer draws the message as it was sent
    assert.deepEqual(withMark(drawAs(s, false, mac)), ["mic", "words", kind], `the panel over the answer: the Mac's ${kind}`);
    const kept = drawAs(s, false, phone);
    assert.deepEqual(withMark(kept), [kind, "mic", "words"], `the panel over the answer: the phone's ${kind}`);
    markBeforeWords(kept, first);
    // a file and the words on the next line of the same paragraph
    const joined = drawAs(s, false, file + "\n" + WORDS);
    assert.deepEqual(withMark(joined), [kind, "mic", "words"], `a ${kind} with the words on the next line`);
    // files alone have no written words, and wear no microphone
    assert.deepEqual(withMark(drawAs(s, true, s.context.trayMessage(done(file), ""))), [kind], `a ${kind} alone wears the microphone`);
  }
  // the pictures' grid and a video over the words
  const many = drawAs(s, true, s.context.trayMessage(done(PICTURE, SECOND, VIDEO), WORDS));
  assert.deepEqual(withMark(many), ["picture", "video", "mic", "words"]);
  // a document's name is its link, not written words
  const pdf = "/uploads/1791398534302337014-report.pdf";
  assert.deepEqual(withMark(drawAs(s, true, pdf + "\n\n" + WORDS)), ["document", "mic", "words"]);
  assert.deepEqual(withMark(drawAs(s, true, pdf)), ["document"], "a document alone wears the microphone");
  // words alone, as before
  const words = drawAs(s, true, WORDS);
  assert.deepEqual(withMark(words), ["mic", "words"]);
  markBeforeWords(words, first);
  // a link the first word opens keeps the microphone outside it
  const linked = drawAs(s, true, PICTURE + "\n\n[" + WORDS + "](https://example.com/)");
  assert.deepEqual(withMark(linked), ["picture", "mic", "words"]);
  assert.equal(linked.querySelector(".answvia")!.parentNode!.tagName, "P", "the microphone stands inside the link");
  // a message typed, or an agent's, wears no microphone
  assert.deepEqual(withMark(drawAs(s, true, PICTURE + "\n\n" + WORDS, {})), ["picture", "words"]);
  assert.deepEqual(withMark(drawAs(s, true, PICTURE + "\n\n" + WORDS, { via: "dictation", by: "agent" })), ["picture", "words"]);
});

test("the microphone is drawn once, again with the words when they are drawn again, and goes with the dictation", () => {
  const s = sandbox();
  const panel = panelIn(s, true);
  const text = s.context.trayMessage(done(VIDEO), WORDS);
  s.context.stackAnswered(panel, [{ text, via: "dictation" }]);
  const mark = panel.querySelector(".answvia");
  // the same message again touches nothing
  s.context.stackAnswered(panel, [{ text, via: "dictation" }]);
  assert.equal(panel.querySelector(".answvia"), mark, "the microphone was drawn again for the same message");
  assert.equal(panel.querySelectorAll(".answvia").length, 1);
  // the cards it names, now known: the words drawn again in place, the microphone with them
  s.context.stackAnswered(panel, [{ text, via: "dictation", refs: { "Invented garden plan": "c9" } }]);
  assert.notEqual(panel.querySelector(".answvia"), mark, "the words were not drawn again");
  assert.deepEqual(withMark(panel), ["video", "mic", "words"]);
  // a message the board has as typed wears none
  s.context.stackAnswered(panel, [{ text }]);
  assert.deepEqual(withMark(panel), ["video", "words"]);
});

test("the sheet draws the microphone on its mark before the words, not on a message's first line", () => {
  const rules = [...TOKENS.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, selector]) => /\.dictated\b/.test(selector))
    .map(([, selector]) => selector.trim());
  assert.deepEqual(rules, [".answmsg.dictated .answvia::before"], "the microphone is not drawn on its own mark alone");
});

// ---- 5. the draw records the phone's input trail keeps of a picked file -------------------
// what a picked photo or video's square does until the send, and what its sent bubble's
// player does after, as entries for the phone's input trail (inputTrail.media): the pick, the
// square's metadata and first frame or error, the press, the kept picture's end, and for each
// player the bubble makes its metadata, first frame, error and readyState at 1, 3 and 10 s.
// and nothing on screen differs for it being kept
interface MediaRun { s: SentAttachmentsSandbox; log: Record<string, unknown>[]; timers: { fn: () => void; ms: number }[] }
function recording(trail: boolean | "throws" | "off" = true): MediaRun {
  const s = sandbox();
  const log: Record<string, unknown>[] = [], timers: { fn: () => void; ms: number }[] = [];
  const ctx = s.context as unknown as Record<string, unknown>;
  // the phone's trail: on in developer mode, off (its on() says so) with the mode off
  if (trail) ctx.inputTrail = { on: () => trail !== "off", media: (e: Record<string, unknown>) => { if (trail === "throws") throw new Error("refused"); log.push(e); } };
  ctx.setTimeout = (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; };
  return { s, log, timers };
}
const words = (log: Record<string, unknown>[]) => log.map(e => e.w);

test("a picked video's square records its pick, metadata, first frame and the press", async () => {
  const { s, log } = recording();
  const run = picked(s, "video");
  // picked in the tray the way trayAdd makes it, which starts the record
  run.it.rec = (s.context as unknown as Record<string, (k: string, n: number) => unknown>).mediaMake("video", 5587872) as typeof run.it.rec;
  // the square's player is made again with its record in place
  const again = picked(s, "video");
  again.it.rec = run.it.rec;
  log.length = 0;
  const player = (s.context as unknown as Record<string, (it: unknown) => void>);
  const it = again.it;
  const sq = again.pic;
  player.trayPreview(it);
  const live = it.face.querySelectorAll("video").at(-1)!;
  Object.assign(live, { duration: 7.25 });
  live.fire("loadedmetadata");
  Object.assign(live, { videoWidth: 1080, videoHeight: 1920, readyState: 2 });
  live.fire("loadeddata");
  await settle();
  assert.ok(sq, "the square has its player");
  const kinds = words(log);
  assert.deepEqual(kinds.slice(0, 3), ["meta", "draw", "keep"], JSON.stringify(log));
  const meta = log[0], draw = log[1], keep = log[2];
  assert.equal(meta.d, 7250);
  assert.equal(draw.how, "loadeddata");
  assert.deepEqual([keep.ok, keep.p], [true, false]);
  assert.ok(!("why" in keep));
  // the press, after the draw: it says the square had drawn and its player's readyState
  (s.context as unknown as Record<string, (it: unknown) => void>).mediaPressed(it);
  const press = log.at(-1)!;
  assert.deepEqual([press.w, press.drew, press.kept, press.rs], ["press", true, true, 2]);
  // a second press says nothing more
  (s.context as unknown as Record<string, (it: unknown) => void>).mediaPressed(it);
  assert.equal(log.filter(e => e.w === "press").length, 1);
});

test("each step that stops the kept picture is named, and a press before the draw says it had not drawn", async () => {
  for (const [why, setup] of [
    ["size", (v: SentAttachmentsElement) => Object.assign(v, { videoWidth: 0, videoHeight: 0, readyState: 2 })],
    ["draw", (v: SentAttachmentsElement) => { Object.assign(v, { videoWidth: 1080, videoHeight: 1920, readyState: 2 }); }],
    ["blob", (v: SentAttachmentsElement) => Object.assign(v, { videoWidth: 1080, videoHeight: 1920, readyState: 2 })],
    ["decode", (v: SentAttachmentsElement) => Object.assign(v, { videoWidth: 1080, videoHeight: 1920, readyState: 2 })],
  ] as const) {
    const { s, log } = recording();
    const ctx = s.context as unknown as Record<string, unknown>;
    // the stand-in canvas fails each step in turn
    const make = (s.context as unknown as { document: { createElement: (t: string) => SentAttachmentsElement } }).document.createElement;
    if (why === "draw") (s.context as unknown as { document: Record<string, unknown> }).document.createElement = (tag: string) => {
      const el = make(tag);
      if (tag === "canvas") (el as unknown as Record<string, unknown>).getContext = () => ({ drawImage: () => { throw new Error("tainted"); } });
      return el;
    };
    if (why === "blob") (s.context as unknown as { document: Record<string, unknown> }).document.createElement = (tag: string) => {
      const el = make(tag);
      if (tag === "canvas") (el as unknown as Record<string, unknown>).toBlob = (done: (b: null) => void) => done(null);
      return el;
    };
    if (why === "decode") ctx.Image = function Image() {
      const img = make("img");
      img.naturalWidth = 0;
      img.decode = () => Promise.resolve();
      return img;
    };
    const run = picked(s, "video");
    run.it.rec = (s.context as unknown as Record<string, (k: string, n: number) => unknown>).mediaMake("video", 1000) as typeof run.it.rec;
    (s.context as unknown as Record<string, (it: unknown) => void>).trayPreview(run.it);
    const live = run.it.face.querySelectorAll("video").at(-1)!;
    // pressed before anything drew
    (s.context as unknown as Record<string, (it: unknown) => void>).mediaPressed(run.it);
    setup(live);
    live.fire("loadeddata");
    await settle();
    const press = log.find(e => e.w === "press")!;
    assert.deepEqual([press.drew, press.kept], [false, false], why + ": " + JSON.stringify(press));
    const keep = log.find(e => e.w === "keep")!;
    assert.deepEqual([keep.ok, keep.why, keep.p], [false, why, true], JSON.stringify(log));
  }
});

test("a square that fails says so, and a photo records its draw and its kept picture the same way", async () => {
  const { s, log } = recording();
  const run = picked(s, "video");
  run.it.rec = (s.context as unknown as Record<string, (k: string, n: number) => unknown>).mediaMake("video", 1000) as typeof run.it.rec;
  (s.context as unknown as Record<string, (it: unknown) => void>).trayPreview(run.it);
  const live = run.it.face.querySelectorAll("video").at(-1)!;
  Object.assign(live, { error: { code: 4 } });
  live.fire("error");
  assert.deepEqual(log.filter(e => e.w === "err").map(e => e.code), [4]);
  const photo = picked(s, "image");
  photo.it.rec = (s.context as unknown as Record<string, (k: string, n: number) => unknown>).mediaMake("image", 2000) as typeof photo.it.rec;
  log.length = 0;
  (s.context as unknown as Record<string, (it: unknown) => void>).trayPreview(photo.it);
  const img = photo.it.face.querySelectorAll("img").at(-1)!;
  img.onload!();
  await settle();
  assert.deepEqual(words(log), ["draw", "keep"], JSON.stringify(log));
  assert.equal(log[0].how, "load");
  assert.equal(log[1].ok, true);
});

test("a sent bubble's player records its poster, whether the bubble is open, its metadata and first frame, and readyState at 1, 3 and 10 s", async () => {
  const { s, log, timers } = recording();
  // one with no kept picture, in a bubble that is open, and one that has its picture
  const open = panelIn(s, true);
  open.classList.add("open");
  s.context.stackAnswered(open, [{ text: VIDEO + "\n\n" + WORDS }]);
  const bare = open.querySelector("video")!;
  await settle();
  const news = log.filter(e => e.w === "bnew");
  assert.equal(news.length, 1);
  assert.deepEqual([news[0].open, news[0].poster], [true, false]);
  Object.assign(bare, { duration: 3.5, readyState: 1 });
  bare.fire("loadedmetadata");
  Object.assign(bare, { readyState: 4 });
  bare.fire("loadeddata");
  assert.deepEqual(log.filter(e => e.w === "bmeta").map(e => e.d), [3500]);
  assert.deepEqual(log.filter(e => e.w === "bdraw").map(e => e.how), ["loadeddata"]);
  Object.assign(bare, { readyState: 3 });
  const marks = timers.filter(t => [1000, 3000, 10000].includes(t.ms));
  assert.deepEqual(marks.map(t => t.ms), [1000, 3000, 10000]);
  for (const t of marks) t.fn();
  assert.deepEqual(log.filter(e => e.w === "brs").map(e => [e.sec, e.rs]), [["1", 3], ["3", 3], ["10", 3]]);
  // a bubble drawn again makes a new player, which is a new record; the same player is not recorded twice
  s.context.sentStills(open.querySelector(".answmsg")!);
  assert.equal(log.filter(e => e.w === "bnew").length, 1);
  const again = draw(s, true, VIDEO);
  await settle();
  assert.equal(log.filter(e => e.w === "bnew").length, 2);
  assert.equal(again.querySelector("video")!.getAttribute("poster"), null);
});

test("a bubble over a file this page kept the picture of records that it had a poster", async () => {
  const { s, log } = recording();
  const video = picked(s, "video");
  video.it.rec = (s.context as unknown as Record<string, (k: string, n: number) => unknown>).mediaMake("video", 1000) as typeof video.it.rec;
  drawnSquare(video);
  await settle();
  s.context.trayLanded(video.el, video.it, 200, { url: VIDEO });
  log.length = 0;
  draw(s, true, s.context.trayMessage(video.el, WORDS));
  await settle();
  assert.deepEqual(log.filter(e => e.w === "bnew").map(e => e.poster), [true]);
});

test("the records change nothing on screen, and a trail that is absent or throws changes nothing either", async () => {
  const shapes: string[] = [];
  for (const trail of [false, true, "throws"] as const) {
    const { s, timers } = recording(trail);
    const video = picked(s, "video"), picture = picked(s, "image");
    if (trail) for (const run of [video, picture]) {
      run.it.rec = (s.context as unknown as Record<string, (k: string, n: number) => unknown>).mediaMake(run.it.kind, 10) as typeof run.it.rec;
      (s.context as unknown as Record<string, (it: unknown) => void>).trayPreview(run.it);
    }
    drawnSquare(video); drawnSquare(picture);
    await settle();
    s.context.trayLanded(video.el, video.it, 200, { url: VIDEO });
    s.context.trayLanded(picture.el, picture.it, 200, { url: PICTURE });
    (s.context as unknown as Record<string, (it: unknown) => void>).mediaPressed(video.it);
    const panel = draw(s, true, s.context.trayMessage(video.el, WORDS));
    for (const t of timers) t.fn();
    const player = panel.querySelector("video")!;
    shapes.push([panel.innerHTML, player.getAttribute("poster") !== null, player.style.aspectRatio,
      video.it.sq.className, picture.it.sq.className].join("|").replace(/blob:invented-\d+/g, "blob"));
  }
  assert.equal(shapes[0], shapes[1], "keeping the records changed the page");
  assert.equal(shapes[0], shapes[2], "a trail that throws changed the page");
});

// ---- the hooks that start and close a pick's record, the cap, and developer mode off --------------
// trayAdd starts a pick's record and trayTake and trayHandOff close it with the press. These run
// the real functions with only the tray's drawing stubbed out, so taking a hook out fails a test
type Ctx = Record<string, (...args: unknown[]) => unknown>;
function tray(s: SentAttachmentsSandbox, files: { name: string; size: number; type: string }[]) {
  const c = s.context as unknown as Ctx;
  for (const name of ["trayListen", "trayOpen", "traySquare", "trayPreview", "trayDraw", "trayPump", "trayForget", "trayLeave"]) c[name] = () => {};
  c.trayBeat = () => ({});
  const card = { trayItems: [] as Record<string, unknown>[], trayHold: null, tick() {}, sq: null };
  (s.context as unknown as Record<string, unknown>).els = { c1: card };
  c.trayOwner = () => "me";
  for (const item of files) { void item; }
  // squares have an animate method in the page; the stand-in gives each item one
  c.traySquare = (_el: unknown, it: unknown) => { (it as Record<string, unknown>).sq = { animate() {}, classList: { add() {} } }; };
  c.trayAdd("c1", files);
  return card;
}
const CLIP = { name: "clip.mov", size: 5587872, type: "video/quicktime" }, SHOT = { name: "shot.jpg", size: 4000, type: "image/jpeg" };

test("picking a video or a photo into the tray starts its record, and a document starts none", () => {
  const { s, log } = recording();
  const card = tray(s, [CLIP, SHOT, { name: "notes.pdf", size: 900, type: "application/pdf" }]);
  assert.deepEqual(log.filter(e => e.w === "pick").map(e => [e.t, e.b]), [["video", 5587872], ["image", 4000]], JSON.stringify(log));
  assert.deepEqual(card.trayItems.map(it => !!it.rec), [true, true, false]);
});

test("the press closes the record of each file, both when the tray takes its files and when a send hands them off", () => {
  for (const how of ["trayTake", "trayHandOff"]) {
    const { s, log } = recording();
    const card = tray(s, [CLIP, SHOT]);
    for (const it of card.trayItems) it.state = "done";
    log.length = 0;
    const c = s.context as unknown as Ctx;
    if (how === "trayTake") c.trayTake(card); else c.trayHandOff(card, [...card.trayItems]);
    assert.deepEqual(log.filter(e => e.w === "press").map(e => [e.drew, e.kept]), [[false, false], [false, false]], how + ": " + JSON.stringify(log));
    assert.deepEqual(card.trayItems, [], how + ": the files stayed in the tray");
  }
});

test("a file picked while the trail is off, or on the Mac with no trail, makes no record and starts no listener or frame callback", () => {
  const present = [] as string[];
  for (const trail of ["off", false, true] as const) {
    const { s, log } = recording(trail);
    const make = (s.context as unknown as { document: { createElement: (t: string) => SentAttachmentsElement } }).document.createElement;
    let frames = 0;
    (s.context as unknown as { document: Record<string, unknown> }).document.createElement = (tag: string) => {
      const el = make(tag);
      if (tag === "video") (el as unknown as Record<string, unknown>).requestVideoFrameCallback = () => { frames++; return 1; };
      return el;
    };
    const run = picked(s, "video");
    const c = s.context as unknown as Ctx;
    run.it.rec = c.mediaMake("video", 10) as typeof run.it.rec;
    c.trayPreview(run.it);
    const live = run.it.face.querySelectorAll("video").at(-1)!;
    live.fire("loadeddata");
    c.mediaPressed(run.it);
    const on = trail === true;
    assert.equal(!!run.it.rec, on, String(trail));
    assert.deepEqual([log.length > 0, live.listening("loadedmetadata") > 0, live.listening("error") > 0, frames > 0], [on, on, on, on], String(trail));
    present.push(String(trail));
  }
  assert.equal(present.length, 3);
});

test("with the trail off a sent bubble's player gets no timer, no listener and no record", async () => {
  for (const [trail, expected] of [["off", 0], [false, 0], [true, 3]] as const) {
    const { s, log, timers } = recording(trail);
    const make = (s.context as unknown as { document: { createElement: (t: string) => SentAttachmentsElement } }).document.createElement;
    let listeners = 0;
    void make;
    const bubble = draw(s, true, VIDEO + "\n\n" + WORDS);
    await settle();
    const player = bubble.querySelector("video")!;
    listeners = player.listening("error") + player.listening("loadeddata");
    assert.equal(timers.filter(t => [1000, 3000, 10000].includes(t.ms)).length, expected, String(trail));
    assert.equal(log.length > 0, expected > 0, String(trail));
    assert.equal(listeners > 0, expected > 0, String(trail));
  }
});

test("a player's readings say whether it wore a picture and was still on the page, so a healthy send is not read as grey", async () => {
  const { s, log, timers } = recording();
  const bubble = draw(s, true, VIDEO + "\n\n" + WORDS);
  await settle();
  const player = bubble.querySelector("video")!;
  // the picture came after the player was made, and a redraw took the player off the page
  assert.equal(log.find(e => e.w === "bnew")!.poster, false);
  player.setAttribute("poster", "blob:invented-1");
  const [first, ...later] = timers.filter(t => [1000, 3000, 10000].includes(t.ms));
  first.fn();
  player.remove();
  for (const t of later) t.fn();
  assert.deepEqual(log.filter(e => e.w === "brs").map(e => [e.sec, e.poster, e.on]), [["1", true, true], ["3", true, false], ["10", true, false]]);
});

test("a long card or many sends record a bounded number of players and picks, those of a send pressed here first", async () => {
  // opening a card with 30 videos records a few of them
  const old = recording();
  for (let i = 0; i < 30; i++) draw(old.s, true, VIDEO + "\n\n" + WORDS);
  await settle();
  assert.equal(old.log.filter(e => e.w === "bnew").length, 4, "an opened card flooded the records");
  // after a send was pressed here, the new players have room of their own, up to a bound
  const sent = recording();
  const card = tray(sent.s, [CLIP]);
  for (const it of card.trayItems) it.state = "done";
  (sent.s.context as unknown as Ctx).trayTake(card);
  for (let i = 0; i < 30; i++) draw(sent.s, true, VIDEO + "\n\n" + WORDS);
  await settle();
  assert.equal(sent.log.filter(e => e.w === "bnew").length, 10);
  // 30 videos picked in a minute record the first 12
  const many = recording();
  tray(many.s, Array.from({ length: 30 }, (_, i) => ({ name: "v" + i + ".mov", size: 1000 + i, type: "video/quicktime" })));
  assert.equal(many.log.filter(e => e.w === "pick").length, 12);
});
