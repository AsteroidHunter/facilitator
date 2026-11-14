/* A card's magic box: where it stands beside the card on the Mac board, how big
   what it shows is in any room (the phone's drawer is one), and the sealed
   frames it shows pages in. What can be worked out without a page is kept
   here, so it is tested without a browser; card-tokens.css holds its look,
   card-logic.js its drawing, and each page its element and wiring. Every
   length on the board is in the 1440 by 900 stage's own pixels. */
(function (root) {
  "use strict";
  // the box at full size, as shares of the card's height: the size
  // set in the layout mock, 67 by 125 edit steps (385.92 by 720)
  // beside the starting card, 133 steps (766.08) tall. SHAPE is width over
  // height. Shares only, so the box's size always comes from the card and the
  // window
  const TALL = 125 / 133;
  const WIDE = 67 / 133;
  const SHAPE = WIDE / TALL;
  // the most the box stands from its card at the board's full size, as a share
  // of the card's width: the gap the Mac laptop's window gives the box, never
  // more, so on a larger window it stays as near its card as it is there. with
  // the starting card that is 52.19, where it was set in the mock
  const GAP = 0.1007;
  // card: the card's rectangle, {left, top, width, height}. fit: the stage's
  // transform and the workspace, {scale, tx, right, clear}, right the screen x
  // of the workspace's inner right edge and clear the room the fit keeps
  // between the board and it (FRAME_CLEAR), all screen pixels. want: what the
  // box shows asks for, in stage pixels:
  // {width, height} for a picture (its own shape, and at most its own size so it
  // is never drawn past its sharpness), {height} for words (their own height at
  // the box's full width) and for an agent's page that has said its height,
  // nothing for a site or a page that has not, which take the whole of it. A
  // picture's want may carry head, the
  // height of the box's own top bar: the bar keeps its height while the
  // picture under it is fitted to what is left.
  // The whole box keeps its shape. It is at full size when that leaves at least
  // `clear` on each side of it in the room right of the card, and as much
  // smaller as it must be when it does not; the board never shrinks for it.
  // Less than half the card's height is too small to read beside it, and the
  // box never stands over the card: then it is not shown at all (shown is
  // false). It stays open, and shows again by itself once the window gives it
  // that room. Inside that whole box, what it shows takes its own size: a
  // picture its own shape, as large as fits, and words their own height, then
  // scroll. The whole box stands with its middle level with the card's.
  // Whatever size results stands in the middle of the room right of the card,
  // so the gap to the card and the gap to the workspace's edge are equal, with
  // its top on the whole box's top. The stage never grows, so once the window
  // is big enough for the board at its full size (scale 1) more window is only
  // more room, and the box would drift from its card with it: there the gap to
  // the card stops at GAP of the card's width, and the gap to the workspace's
  // edge takes the rest. Under that share, and wherever the board is shrunk to
  // fit, the box stands as it always has.
  // side "left" stands it in the room left of the card instead, the same way
  // turned over: fit.left is then the screen x of the workspace's inner left
  // edge, and the gap is kept to the card's left edge. The agent's response
  // piped out beside a long reply (index.html) stands either side
  function place(card: MagicRect, fit: MagicFit, want?: MagicWant | null, side?: string) {
    const scale = fit.scale || 1;
    const leftward = side === "left";
    const edge = ((leftward ? fit.left! : fit.right) - fit.tx) / scale;   // the workspace's edge, on the stage
    const clear = (fit.clear || 0) / scale;
    const middle = card.top + card.height / 2;
    const near = leftward ? card.left : card.left + card.width;
    const room = leftward ? near - edge : edge - near;
    let width = Math.max(0, Math.min(card.height * WIDE, room - 2 * clear)), height = width / SHAPE;
    const shown = height >= card.height / 2;
    const top = middle - height / 2;
    // the whole box's gap to the card with the room shared evenly, and what it
    // is held to; what the box shows is centred in the whole box as before
    const spare = (room - width) / 2;
    const held = scale >= 1 ? Math.min(spare, GAP * card.width) : spare;
    ({ width, height } = fitRoom({ width, height }, want));
    const gap = (room - width) / 2 - (spare - held);
    const left = leftward ? near - gap - width : near + gap;
    return { left, top, width, height, shown };
  }
  // what the box shows, at its own size inside a room {width, height}: want as
  // place() takes it. The phone's drawer is such a room, with no card beside it.
  // MagicBox.fit
  function fitRoom(room: { width: number; height: number }, want?: MagicWant | null) {
    let { width, height } = room;
    if (want && want.width! > 0 && want.height > 0) {
      const head = Math.min(want.head || 0, height);
      const s = Math.min(1, width / want.width!, (height - head) / want.height);
      width = want.width! * s;
      height = want.height * s + head;
    } else if (want && want.height > 0) {
      height = Math.min(height, want.height);
    }
    return { width, height };
  }
  // the box expanded over the dimmed board, by the green button at the other
  // end of its bar from the cross: BIG of the room's width and of its height,
  // centred in it. the room is the Mac's window and the phone's screen,
  // {left, top, width, height}; the phone's box itself fills its whole screen,
  // and keeps its bar's buttons where they stand in this one (m.html).
  // inside: the part of the room it must keep to (the phone's screen inside
  // its safe areas, clear of the notch and the home bar), whose edges cut it.
  // square: a site that will not be framed, which stays a square, as large as
  // the shorter side allows, in the middle
  const BIG = { mac: 0.9, phone: 0.95 };
  function grow(room: MagicRect, share: number, square?: boolean, inside?: MagicRect | null) {
    let width = room.width * share, height = room.height * share;
    let left = room.left + (room.width - width) / 2, top = room.top + (room.height - height) / 2;
    if (inside) {
      const right = Math.min(left + width, inside.left + inside.width), bottom = Math.min(top + height, inside.top + inside.height);
      left = Math.max(left, inside.left); top = Math.max(top, inside.top);
      width = Math.max(0, right - left); height = Math.max(0, bottom - top);
    }
    if (square) {
      const side = Math.min(width, height);
      left += (width - side) / 2; top += (height - side) / 2;
      width = height = side;
    }
    return { left, top, width, height };
  }
  // a page an agent wrote runs sealed off: its frame has scripts and nothing
  // else, so its origin is its own and never the board's (no same origin, no
  // forms, no popups, no way to the top window). Its buttons, fields and
  // drawings work, since they are its own script. This policy stands first
  // in the page, ahead of anything the agent wrote, so the page loads nothing
  // from anywhere and sends nothing anywhere. A second policy the agent adds
  // can only narrow it further
  const PAGE_SANDBOX = "allow-scripts";
  const PAGE_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
    "img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; " +
    "form-action 'none'; base-uri 'none'";
  // the page may not take the keys by itself: it comes beside the card while the
  // person may be typing there. Run ahead of anything the agent wrote, this
  // makes focusing anything in the page, or the page itself, do nothing unless
  // the person has just clicked or typed in it, so a field the person clicks
  // still takes the caret and a widget may still move it on after a click.
  // A browser that cannot tell whether the person did leaves focus alone
  const KEYS_GUARD = "(() => {" +
    "const ua = navigator.userActivation, asked = () => !!ua && ua.isActive;" +
    "for (const P of [HTMLElement.prototype, SVGElement.prototype, globalThis.MathMLElement && MathMLElement.prototype]) {" +
    "const real = P && P.focus; if (!real) continue;" +
    "Object.defineProperty(P, 'focus', { value: function focus(o) { if (asked()) return real.call(this, o); } }); }" +
    "const win = window.focus;" +
    "Object.defineProperty(window, 'focus', { value: function focus() { if (asked()) return win.call(window); } });" +
    "})();";
  // nor may the page zoom the whole board. the Mac board stops a pinch and
  // command with = + - or 0 on its own page (installMacZoomGuard and
  // chromeShortcutBlocked in index.html), and the phone stops Safari's pinch
  // (m.html), but neither reaches into a frame: once the page is clicked in
  // the keys go to the page, and a pinch over it is the page's. Run
  // ahead of anything the agent wrote, this stops the same in the page: on the
  // Mac a wheel with control, which is how Chrome sends a pinch, and command
  // with = + - or 0 read as the board reads them (cardCommandKey); everywhere
  // Safari's pinch. Only the browser's zoom is stopped, so the page's own
  // listeners still hear each of them
  const ZOOM_GUARD = "(() => {" +
    "const stop = e => { if (e.cancelable) e.preventDefault(); };" +
    "for (const t of ['gesturestart', 'gesturechange']) addEventListener(t, stop, { capture: true, passive: false });" +
    "if (!/^Mac/.test(navigator.platform) && !(navigator.userAgentData && navigator.userAgentData.platform === 'macOS')) return;" +
    "addEventListener('wheel', e => { if (e.ctrlKey) stop(e); }, { capture: true, passive: false });" +
    "addEventListener('keydown', e => { const raw = (e.key || '').toLowerCase(), code = { Equal: '=', Minus: '-', Digit0: '0' }[e.code];" +
    "const k = code && (!raw || raw === 'dead' || raw === 'unidentified' || (raw.length === 1 && !/[ -~]/.test(raw))) ? code : raw;" +
    "if (e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing && (e.shiftKey ? k === '+' || k === '=' : ['+', '=', '-', '0'].includes(k))) stop(e); }, true);" +
    "})();";
  // the page's own height, for a board that sizes the box to it: how far down
  // its words and pictures reach, with the body's own white under them, which
  // does not grow with the frame, so a box made shorter to fit it measures the
  // same again. Said as the word, a space and the height in the page's pixels,
  // once it has loaded and again whenever it changes (a picture arriving)
  const PAGE_HEIGHT = "const say = () => { const b = document.body; if (!b) return;" +
    "const r = document.createRange(); r.selectNodeContents(b);" +
    "const s = getComputedStyle(b), d = getComputedStyle(document.documentElement), n = v => parseFloat(v) || 0;" +
    "const h = Math.ceil(r.getBoundingClientRect().bottom + scrollY + n(s.paddingBottom) + n(s.borderBottomWidth) +" +
    " n(s.marginBottom) + n(d.paddingBottom) + n(d.borderBottomWidth));" +
    "if (h > 0 && h !== say.h) { say.h = h; parent.postMessage(W + ' ' + h, '*'); } };" +
    "addEventListener('load', () => { say(); if (window.ResizeObserver) new ResizeObserver(say).observe(document.body); });" +
    "document.addEventListener('load', say, true);";
  // control+option+left typed in the page never reaches the board, since a
  // sealed frame keeps its keys to itself, so the page says it to the board:
  // the word, a space and "back". It stands ahead of the agent's own script, in
  // capture on the window, which the agent's listeners cannot get in front of
  const PAGE_BACK = "addEventListener('keydown', e => {" +
    "if (e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowLeft') {" +
    "e.preventDefault(); parent.postMessage(W + ' back', '*'); } }, true);";
  // Escape typed in the page puts the expanded box back to its size, and it too
  // never reaches the board from a sealed frame: the page says it, the word, a
  // space and "escape". It is read once every listener has had the key, so a
  // page that answers Escape itself (by preventDefault) keeps it
  const PAGE_ESCAPE = "addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing)" +
    " setTimeout(() => { if (!e.defaultPrevented) parent.postMessage(W + ' escape', '*'); }); }, true);";
  // the phone's input trail (card-report.js inputTrail) records where each
  // key went, and one typed in the page never reaches the board: the page says
  // its kind and never the key, the word, a space, "trail", a space, one of
  // letter, digit, enter, backspace, arrow, escape or other, and the modifier
  // keys held (ctrl, alt, shift, meta, joined by +) when there are any
  const PAGE_TRAIL = "addEventListener('keydown', e => { if (!e.isTrusted) return; const k = typeof e.key === 'string' ? e.key : '';" +
    "const kind = k === 'Enter' ? 'enter' : k === 'Backspace' ? 'backspace' : k === 'Escape' ? 'escape'" +
    " : /^Arrow(Up|Down|Left|Right)$/.test(k) ? 'arrow' : [...k].length === 1 && /\\p{L}/u.test(k) ? 'letter'" +
    " : /^\\p{Nd}$/u.test(k) ? 'digit' : 'other';" +
    "const m = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.metaKey && 'meta'].filter(Boolean).join('+');" +
    "parent.postMessage(W + ' trail ' + kind + (m ? ' ' + m : ''), '*'); }, true);";
  // a touch, a press or a scroll gesture in the page, said for the active minutes
  // (MagicBox.inputWord, and the page's hooks.input): the word, a space and "touch", no coordinates
  // and nothing else, at most one every two seconds, and only for a real one (a
  // script cannot make it say so)
  const PAGE_TOUCH = "(() => { let at = 0; const say = e => { if (!e.isTrusted) return; const t = Date.now(); if (t - at < 2000) return;" +
    "at = t; parent.postMessage(W + ' touch', '*'); };" +
    "for (const k of ['pointerdown', 'touchstart', 'wheel']) addEventListener(k, say, { capture: true, passive: true }); })();";
  // command+T, the board's key for a new card, typed in the page would never
  // reach the board either, and Chrome would open a tab for it: the page stops
  // it and says it to the board, the word, a space and "create". Command alone,
  // and the T read as the board reads it (cardCommandKey): the character the
  // layout gives, or the physical key when that is no plain character
  const PAGE_CREATE = "addEventListener('keydown', e => { const k = (e.key || '').toLowerCase();" +
    "if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (k === 't' || (!/^[ -~]$/.test(k) && e.code === 'KeyT'))) {" +
    "e.preventDefault(); parent.postMessage(W + ' create', '*'); } }, true);";
  // control+S scrolls the page in the box as it scrolls the card. The board
  // cannot reach into a sealed frame, so the page is the one that scrolls, and
  // everything between is a short word to and fro (never a handle on either
  // side): the page says how far it has scrolled, how tall it is and how tall
  // its window is, "scroll top whole window n", each time any of them changes;
  // the board asks it to go somewhere, "to top n" (n counts the asks, and the
  // page gives the last one it has done back in its next word, so a report
  // that was in the air when the board moved on is never taken for where the
  // page is), and to give at an end, "bounce" with the keyframes. The page
  // also says the keys typed in it, for the board's own hold-to-scroll motion
  // to follow: "key" and a list of the kind (down or up), the key when it is
  // S or Control and nothing else, the four modifiers and whether it repeats.
  // A field in the page keeps control+S to itself
  const PAGE_SCROLL = "(() => {" +
    "const R = () => document.scrollingElement || document.documentElement; let done = 0, last = '', wait = 0, bounce = null;" +
    "const tell = () => { wait = 0; const r = R(), m = Math.round(r.scrollTop) + ' ' + r.scrollHeight + ' ' + r.clientHeight + ' ' + done;" +
    "if (m !== last) { last = m; parent.postMessage(W + ' scroll ' + m, '*'); } };" +
    "const soon = () => { if (!wait) wait = setTimeout(tell, 16); };" +
    "addEventListener('scroll', soon, true); addEventListener('resize', soon);" +
    "addEventListener('load', () => { soon(); if (window.ResizeObserver) { const o = new ResizeObserver(soon);" +
    "o.observe(document.documentElement); if (document.body) o.observe(document.body); }" +
    "new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true }); });" +
    "document.addEventListener('load', soon, true);" +
    "addEventListener('message', e => { if (e.source !== parent || typeof e.data !== 'string' || !e.data.startsWith(W + ' ')) return;" +
    "const w = e.data.slice(W.length + 1);" +
    "if (w.startsWith('to ')) { const [y, n] = w.slice(3).split(' ').map(Number);" +
    "if (isFinite(y) && isFinite(n)) { done = n; R().scrollTo({ top: y, behavior: 'instant' }); soon(); } }" +
    "else if (w.startsWith('bounce ')) { try { const [k, o] = JSON.parse(w.slice(7));" +
    "if (bounce) bounce.cancel(); bounce = document.documentElement.animate(k, o); } catch (_) {} } });" +
    "const say = (t, e) => parent.postMessage(W + ' key ' + JSON.stringify([t, e.key === 's' || e.key === 'S' || e.key === 'Control' ? e.key : ''," +
    "!!e.ctrlKey, !!e.shiftKey, !!e.metaKey, !!e.altKey, !!e.repeat]), '*');" +
    "addEventListener('keydown', e => { const t = e.target, field = t && t.closest && t.closest('input, textarea, select, [contenteditable]');" +
    "if (field && (e.key === 's' || e.key === 'S')) return say('down', { key: '' });" +
    "if (e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey && !e.isComposing && (e.key === 's' || e.key === 'S')) e.preventDefault();" +
    "say('down', e); }, true);" +
    "addEventListener('keyup', e => say('up', e), true);" +
    "addEventListener('blur', e => { if (e.target === window) say('up', { key: '' }); }, true);" +
    "})();";
  // a page kept loaded out of sight (magicView's keep) makes no sound, and
  // otherwise runs on as if it were shown. The board says the word, a space
  // and "hush" as it hides the page, and "sound" as it shows it again. Hushed,
  // the page is muted and nothing more: its Web Audio reaches the speakers
  // through a gain of its own, which goes to nothing, and its audio and video
  // are muted, so a sound it starts meanwhile, from a timer, plays unheard when
  // it would have played and is over, and its clocks and timers keep their
  // time. Shown again it is heard as it is then: a sound still going is heard
  // from where it has got to, and nothing it made while hidden comes late.
  // Speech, which cannot be muted, is cut off, and words it says meanwhile are
  // never said. A context is reached at its own output, which every sound of it
  // is joined to, and a clip by its play() or its play event, in the document
  // and in any shadow root; the page reads its own muted, never the hush's. It
  // stands ahead of the agent's own script, so every one the page makes is
  // known. A frame the page makes of its own is out of its reach, and a page
  // with one is not kept (magicView's keep). Anything in it that fails stops it
  // alone, never the words after it in the same script
  const PAGE_HUSH = "(() => { try {" +
    "let hushed = false; const outs = new Map(), clips = new Set(), quiet = new Map();" +
    "const put = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });" +
    "const AN = window.AudioNode && AudioNode.prototype, AD = window.AudioDestinationNode, BA = window.BaseAudioContext || window.AudioContext || window.webkitAudioContext," +
    " OA = window.OfflineAudioContext || window.webkitOfflineAudioContext;" +
    "const level = (g, v) => { try { const p = g.gain, t = g.context.currentTime; p.cancelScheduledValues(t); p.setTargetAtTime(v, t, 0.01); } catch (_) { try { g.gain.value = v; } catch (_) {} } };" +
    "if (AN && AD && BA) { const join = AN.connect, part = AN.disconnect, gain = BA.prototype.createGain;" +
    "const out = t => { if (!(t instanceof AD) || (OA && t.context instanceof OA)) return null; let g = outs.get(t);" +
    "if (!g) { try { g = gain.call(t.context); g.gain.value = hushed ? 0 : 1; join.call(g, t); outs.set(t, g); } catch (_) { return null; } } return g; };" +
    "put(AN, 'connect', function connect(t) { const g = out(t); if (!g) return join.apply(this, arguments); const a = [...arguments]; a[0] = g; join.apply(this, a); return t; });" +
    "put(AN, 'disconnect', function disconnect(t) { const g = outs.get(t); if (!g) return part.apply(this, arguments); const a = [...arguments]; a[0] = g; return part.apply(this, a); }); }" +
    "const MP = window.HTMLMediaElement && HTMLMediaElement.prototype, M = MP && Object.getOwnPropertyDescriptor(MP, 'muted');" +
    "const mute = m => { if (quiet.has(m)) return; quiet.set(m, M.get.call(m)); M.set.call(m, true); };" +
    "const drop = () => { for (const m of clips) if (m.paused && !m.isConnected) clips.delete(m); };" +
    "const heard = m => { if (!M || !M.get || !M.set || !(m instanceof HTMLMediaElement)) return; if (clips.size > 50) drop(); clips.add(m); if (hushed) mute(m); };" +
    "if (M && M.get && M.set) { const caught = e => heard(e.target);" +
    "addEventListener('play', caught, true);" +
    "const AS = Element.prototype.attachShadow;" +
    "if (AS) put(Element.prototype, 'attachShadow', function attachShadow(o) { const r = AS.call(this, o); r.addEventListener('play', caught, true); return r; });" +
    "const PL = MP.play; put(MP, 'play', function play() { heard(this); return PL.call(this); });" +
    "Object.defineProperty(MP, 'muted', { enumerable: true, configurable: true, get() { return quiet.has(this) ? quiet.get(this) : M.get.call(this); }," +
    " set(v) { if (hushed) heard(this); if (quiet.has(this)) quiet.set(this, !!v); else M.set.call(this, v); } }); }" +
    "const SP = window.SpeechSynthesis && SpeechSynthesis.prototype, say = SP && SP.speak, cut = SP && SP.cancel;" +
    "if (SP) put(SP, 'speak', function speak(u) { if (!hushed) return say.call(this, u); });" +
    "addEventListener('message', e => { if (e.source !== parent || (e.data !== W + ' hush' && e.data !== W + ' sound')) return;" +
    "const on = e.data === W + ' hush'; if (on === hushed) return; hushed = on;" +
    "for (const [d, g] of outs) { if (d.context.state === 'closed') outs.delete(d); else level(g, on ? 0 : 1); }" +
    "if (!on) { for (const [m, v] of quiet) { try { M.set.call(m, v); } catch (_) {} } quiet.clear(); return; }" +
    "drop(); for (const m of new Set([...clips, ...document.querySelectorAll('audio, video')])) heard(m);" +
    "if (SP && (speechSynthesis.speaking || speechSynthesis.pending)) cut.call(speechSynthesis); });" +
    "} catch (_) {} })();";
  // the Mac's box shows no scrollbar inside a page, the board's rule for every
  // scroller (card-tokens.css) restated for the frame, which the board's sheet
  // does not reach. A page wider than the box scrolls sideways inside it, as
  // quietly as it scrolls down, so none of it is out of reach; a page that fits
  // has nothing to scroll and looks as it always did. It stands ahead of the
  // agent's own styles, which may still say otherwise
  const CALM = "<style>*{scrollbar-width:none}*::-webkit-scrollbar{display:none}html{overflow-x:auto}</style>";
  // the phone's page takes a finger itself, and a quick second tap on one of
  // its buttons would zoom the whole phone page: the phone's rule for every
  // element (m.html), which its sheet does not reach in the frame, restated
  // there. It stands ahead of the agent's own styles, which may still say
  // otherwise
  const TAPS = "<style>*{touch-action:manipulation}</style>";
  // a widget's page (an html box its agent named a widget) talks with the
  // board in plain JSON objects, JSON-RPC 2.0's shape, over the same channel:
  // a request {jsonrpc, id, method, params} is answered once with {jsonrpc, id,
  // result} or {jsonrpc, id, error: {code, message}}, and the board's own notes
  // carry no id. This gives the page one way to do it, window.facilitator,
  // ahead of the agent's own script:
  //   facilitator.ready()            -> {thread, trev, state, srev}: what was
  //                                     said in it so far and its own memory
  //   facilitator.send(text, about)  -> {id}: the person's message, about one
  //                                     of the page's own ids; the board takes
  //                                     it only just after the person's own
  //                                     click or key in the box
  //   facilitator.save(state)        -> {srev}: the widget's own memory
  //   facilitator.on("data", fn)     -> fn({thread, trev}) each time the
  //                                     agent answers, or another copy of the
  //                                     page sends, with no reload
  // It adds no power: a page could post the same objects itself. Its requests
  // go once the page has said its word on load, so the board has heard the
  // word first (magicView). The board also hands it control+shift+left and
  // right typed on the board while the box is expanded (widget/key, with the
  // key and its modifiers), which never reach a frame without the focus: the
  // page gets them as a keydown of its own, on what has its focus, so a page
  // that listens for those keys flips with them and needs nothing more
  const WIDGET = "(() => {" +
    "const waiting = new Map(), early = [], heard = { data: [] }; let n = 0, loaded = false, ready = null;" +
    "const post = m => parent.postMessage(m, '*');" +
    "const key = p => { if (!p || typeof p !== 'object') return;" +
    "(document.activeElement || document.body || document).dispatchEvent(new KeyboardEvent('keydown', { key: String(p.key || ''), code: String(p.code || '')," +
    " ctrlKey: p.ctrlKey === true, shiftKey: p.shiftKey === true, altKey: p.altKey === true, metaKey: p.metaKey === true, repeat: p.repeat === true," +
    " bubbles: true, cancelable: true, composed: true })); };" +
    "addEventListener('load', () => { loaded = true; for (const m of early.splice(0)) post(m); });" +
    "const ask = (method, params) => new Promise((resolve, reject) => {" +
    "const id = 'w' + (++n).toString(36) + Math.random().toString(36).slice(2, 10); waiting.set(id, { resolve, reject });" +
    "const m = { jsonrpc: '2.0', id, method, params }; if (loaded) post(m); else early.push(m); });" +
    "addEventListener('message', e => { const m = e.data;" +
    "if (e.source !== parent || !m || typeof m !== 'object' || m.jsonrpc !== '2.0') return;" +
    "if (typeof m.id === 'string' && waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id);" +
    "if (m.error) w.reject(m.error); else w.resolve(m.result); return; }" +
    "if (m.method === 'widget/data') { for (const fn of heard.data) { try { fn(m.params); } catch (_) {} } }" +
    "else if (m.method === 'widget/key') key(m.params); });" +
    "Object.defineProperty(window, 'facilitator', { value: Object.freeze({" +
    "ready: () => ready || (ready = ask('widget/ready', {}))," +
    "send: (text, about) => ask('widget/send', { text: String(text == null ? '' : text), about: about == null ? '' : String(about) })," +
    "save: state => ask('widget/state', { state })," +
    "on: (what, fn) => { if (heard[what] && typeof fn === 'function') heard[what].push(fn); } }) });" +
    "})();";
  // word: when given, the page tells the board it is still itself each time it
  // finishes loading, by posting the word to it. A page that has tried to send
  // its frame elsewhere (which its holder refuses, holderDoc) loads without
  // saying it, and the board puts the page back.
  // sized: the page says its own height too (PAGE_HEIGHT), and relays the
  // board's keys a sealed frame keeps (PAGE_BACK, PAGE_CREATE, PAGE_ESCAPE) and
  // scrolls and says its keys for control+S (PAGE_SCROLL) and says a touch
  // (PAGE_TOUCH); the Mac's box asks
  // for it. tall: the page says its height, Escape, the kind of each key
  // (PAGE_TRAIL) and a touch (PAGE_TOUCH) and nothing more, for the phone's drawer, which lays the page
  // out that tall and scrolls the box, and keeps a second tap from zooming
  // (TAPS). widget: the page is a widget and is given its way to talk with the
  // board (WIDGET), after the word, so the word is said first on load. every page with a word goes quiet while the board
  // keeps it out of sight (PAGE_HUSH)
  function pageDoc(html: unknown, word?: string, sized?: boolean, tall?: boolean, widget?: boolean) {
    const W = JSON.stringify(String(word)).replace(/</g, "\\u003c");
    const told = PAGE_HUSH + (sized ? PAGE_BACK + PAGE_CREATE + PAGE_ESCAPE + PAGE_HEIGHT + PAGE_SCROLL + PAGE_TOUCH : tall ? PAGE_HEIGHT + PAGE_ESCAPE + PAGE_TRAIL + PAGE_TOUCH : "");
    const hello = word ? '<script>addEventListener("load", () => parent.postMessage(' + W + ', "*"))' +
      (told ? ';(() => { const W = ' + W + '; ' + told + ' })()' : "") + (widget ? ";" + WIDGET : "") + '</script>' : "";
    return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + PAGE_POLICY + '">' +
      '<meta name="referrer" content="no-referrer">' + (sized ? CALM : tall ? TAPS : "") + '<script>' + KEYS_GUARD + ZOOM_GUARD + '</script>' + hello +
      String(html == null ? "" : html);
  }
  // whether a word the frame posted (word is the frame's own, W above) is the person's
  // input, for the active minutes: a touch, the kind of a key (PAGE_TRAIL) or a key pressed
  // down (PAGE_SCROLL's), never one let go, a height or where the page has scrolled to
  function inputWord(word: string, data: unknown) {
    if (typeof data !== "string") return false;
    return data === word + " touch" || data.startsWith(word + " trail ") || data.startsWith(word + ' key ["down"');
  }
  // the page may still send its own frame to another address, carrying
  // anything in the address: a sandbox lets a frame move itself, no policy in
  // the page reaches its own frame, and the request is out before the board
  // could put the page back. What a frame may be sent to is the frame-src of
  // the document it stands in, which Chrome and Safari check each move of the
  // frame against before anything is fetched (CSP's frame-src, which
  // "restricts the URLs which may be loaded into child navigables"). The
  // board's own page cannot say none there, since a website's box frames the
  // site. So the page stands in a holder, sealed as the page is (PAGE_SANDBOX)
  // and under the page's own policy, with its frame-src 'none': the page, a
  // srcdoc, is never fetched and loads, and every address it sends its frame
  // to is refused before it is asked for. The page cannot move the holder,
  // which is not its own frame (its sandbox). The holder hands on whatever the
  // page and the board post to each other, as it is, so each hears the other
  // as before, and says true, which it never hands on from the page, each
  // time the page in it has loaded, which the board takes as the page's load
  const HOLDER = "<style>html,body{margin:0;height:100%;overflow:hidden}" +
    "iframe{display:block;border:0;width:100%;height:100%}</style>";
  function holderDoc(page: unknown) {
    const P = JSON.stringify(String(page)).replace(/</g, "\\u003c");
    return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + PAGE_POLICY + '">' +
      '<meta name="referrer" content="no-referrer">' + HOLDER + '<body><script>(() => {' +
      'const f = document.createElement("iframe");' +
      'f.setAttribute("sandbox", ' + JSON.stringify(PAGE_SANDBOX) + '); f.setAttribute("referrerpolicy", "no-referrer");' +
      'addEventListener("message", e => {' +
      'if (e.source === f.contentWindow && e.data !== true) parent.postMessage(e.data, "*", [...e.ports]);' +
      'else if (e.source === parent && f.contentWindow) f.contentWindow.postMessage(e.data, "*", [...e.ports]); });' +
      'f.addEventListener("load", () => parent.postMessage(true, "*"));' +
      'f.srcdoc = ' + P + '; document.body.append(f); })();</script>';
  }
  // a website runs as itself, on its own origin, which is never the board's;
  // its frame is credentialless, so the person's cookies, storage and saved
  // passwords stay out of it, and it may not open windows or move the board
  const SITE_SANDBOX = "allow-scripts allow-same-origin allow-forms";
  root.MagicBox = { TALL, WIDE, SHAPE, GAP, place, fit: fitRoom, BIG, grow, PAGE_SANDBOX, PAGE_POLICY, KEYS_GUARD, ZOOM_GUARD, PAGE_HUSH, WIDGET, pageDoc, holderDoc, inputWord, SITE_SANDBOX };
})(globalThis);
