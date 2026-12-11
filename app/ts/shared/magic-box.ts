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
  // once it has loaded and again whenever it changes (a picture arriving).
  // Nothing is said while the page is not laid out, its root with no box: a
  // frame out of sight (display:none), or one Chrome has not yet drawn since
  // it was made or shown again, measures none of its words and pictures, only
  // its body's padding (12 for a body padded 12), and the board took that as
  // the page's height and drew the box as a thin bar until the page said its
  // real one. The page is measured again as it is laid out (the observer)
  const PAGE_HEIGHT = "const say = () => { const b = document.body; if (!b || !document.documentElement.getClientRects().length) return;" +
    "const r = document.createRange(); r.selectNodeContents(b);" +
    "const s = getComputedStyle(b), d = getComputedStyle(document.documentElement), n = v => parseFloat(v) || 0;" +
    "const h = Math.ceil(r.getBoundingClientRect().bottom + scrollY + n(s.paddingBottom) + n(s.borderBottomWidth) +" +
    " n(s.marginBottom) + n(d.paddingBottom) + n(d.borderBottomWidth));" +
    "if (h > 0 && h !== say.h) { say.h = h; parent.postMessage(W + ' ' + h, '*'); } };" +
    "addEventListener('load', () => { say(); if (window.ResizeObserver) new ResizeObserver(say).observe(document.body); });" +
    "document.addEventListener('load', say, true);";
  // the page says it has drawn itself at a new size: the frame after its window is resized, the
  // word, " drawn " and its window's width and height ("500x400"). the Mac's box holds a page at
  // its old size while it fades and lays it out at its new one unseen, and shows it once this is said
  const PAGE_DRAWN = "addEventListener('resize', () => requestAnimationFrame(() => setTimeout(() =>" +
    " parent.postMessage(W + ' drawn ' + innerWidth + 'x' + innerHeight, '*'))));";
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
  // the phone plays a video or a sound through its silent switch only while its page's audio is on
  // "playback", and a sealed frame shows its holder's page no play event, so the page says it:
  // the word, a space, "playing" and 1 while any audio or video in it is playing and heard, 0
  // once none is, each time that changes. Heard is a clip in the page that is neither paused nor
  // ended, nor in error, nor muted, with its volume up: one muted makes no sound and takes
  // nothing from the phone's other audio. A page hushed (PAGE_HUSH) is heard as none, which it
  // says as it is hushed and says afresh, if a clip still plays, as it is shown. It stands ahead of
  // the agent's own script, so every clip the page makes is known, in the document and in any
  // shadow root; a clip taken out of the page while it plays sends its pause to no one there, so
  // what plays is looked at again each second while any does. A clip played without ever being
  // put in the page (new Audio(), the usual way to play a sound) sends its events to no one there
  // either: its play() is how it is known (loose), and from then its own events are listened to.
  // Web Audio and speech are not said: the phone's audio plays them as ambient sound, silent
  // switch and all, as it always did. Anything in it that fails stops it alone
  const PAGE_PLAYING = "(() => { try {" +
    "const MP = window.HTMLMediaElement && HTMLMediaElement.prototype; if (!MP) return;" +
    "let hushed = false, said = 0, sweep = 0; const going = new Set(), loose = new WeakSet();" +
    "const heard = m => (m.isConnected || loose.has(m)) && !m.paused && !m.ended && !m.error && !m.muted && m.volume > 0;" +
    "const tell = () => { for (const m of [...going]) if (!heard(m)) going.delete(m);" +
    "const n = !hushed && going.size ? 1 : 0;" +
    "if (n !== said) { said = n; parent.postMessage(W + ' playing ' + n, '*'); }" +
    "if (going.size && !sweep) sweep = setInterval(tell, 1000); else if (!going.size && sweep) { clearInterval(sweep); sweep = 0; } };" +
    "const note = e => { const m = e.target; if (!(m instanceof HTMLMediaElement)) return; if (heard(m)) going.add(m); else going.delete(m); tell(); };" +
    "const TYPES = ['play', 'playing', 'pause', 'ended', 'emptied', 'error', 'volumechange'];" +
    "for (const t of TYPES) addEventListener(t, note, true);" +
    "const PL = MP.play;" +
    "if (PL) Object.defineProperty(MP, 'play', { value: function play() { try { if (!this.isConnected && !loose.has(this)) { loose.add(this); for (const t of TYPES) this.addEventListener(t, note); } } catch (_) {}" +
    " return PL.call(this); }, writable: true, enumerable: true, configurable: true });" +
    "const AS = Element.prototype.attachShadow;" +
    "if (AS) Object.defineProperty(Element.prototype, 'attachShadow', { value: function attachShadow(o) { const r = AS.call(this, o); for (const t of TYPES) r.addEventListener(t, note, true); return r; }," +
    " writable: true, enumerable: true, configurable: true });" +
    "addEventListener('message', e => { if (e.source !== parent || (e.data !== W + ' hush' && e.data !== W + ' sound')) return;" +
    "hushed = e.data === W + ' hush'; tell(); });" +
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
  // the phone lays the page out as tall as it says it is and scrolls the box
  // over it (magicView's hooks.tall), so the page has nothing of its own to
  // scroll. What it says is where its words and pictures end (PAGE_HEIGHT),
  // short of a last margin under them, so the page stood a few pixels taller
  // than its frame and scrolled in it, and on the iPhone a drag over the page
  // went to those few pixels, stretched past them and sprang back, and the box
  // never moved. The page is held still in its frame, every drag over it
  // scrolls the box, and only that blank margin is cut. Not even sideways: a
  // page wider than the phone's box is refused by the check (judge), and a
  // part wide on purpose scrolls in its own frame (BASE). It wins over the
  // agent's own styles, since a page that asks its root to scroll would
  // bring the stuck box back
  const STILL = "<style>html{overflow:hidden!important}</style>";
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
    "save: state => { try { Object.defineProperty(window, Symbol.for('facilitator.saved'), { value: true, configurable: true }); } catch (_) {} return ask('widget/state', { state }); }," +
    "on: (what, fn) => { if (heard[what] && typeof fn === 'function') heard[what].push(fn); } }) });" +
    "})();";
  // what the box gives every page, ahead of the agent's own script and styles,
  // so a page written the plain way works in the sealed frame, on the Mac and
  // the phone alike (the runbook's "What the box gives a page")
  //
  // BASE: a weak sheet, which every rule of the page beats (zero specificity,
  // and it comes first). Pictures and drawings shrink to the box rather than
  // run past it, and a part marked data-box="scroll" gets its own sideways
  // scroller, so a table, a timeline or a keyboard too wide for the box scrolls
  // inside its own frame while the page itself fits. It forces no tap size and
  // no single column: a small button and a side-by-side layout are the page's
  // own, and the check only warns of them (judge)
  const BASE = "<style>:where(img,video,canvas,svg,iframe){max-width:100%}:where(img,video){height:auto}" +
    "[data-box~=scroll]{overflow-x:auto;max-width:100%}</style>";
  // the most of a page's kept store (its storage and its fields), as JSON; the
  // server keeps no more (STORE_MAX in server.py) and the page sends no more
  const STORE_MAX = 64 * 1024;
  // PAGE_KIT: the browser's own ways, made to work where the seal takes them
  // away. A sealed frame has no storage of its own (localStorage throws) and
  // may not write the clipboard, so a page that saves its settings or copies its
  // export the plain way would do nothing, and say nothing. Run ahead of the
  // agent's script, with W the page's word and KEPT what the board kept of it
  // last time ({local, fields}):
  //  - localStorage and sessionStorage are stand-ins (a Proxy over a Map, with
  //    getItem, setItem, removeItem, clear, key, length and property access),
  //    filled from KEPT. localStorage changes go to the board a moment after
  //    each (page/store, the whole store, the latest kept); sessionStorage lives
  //    as long as the frame does
  //  - a page that has touched neither storage nor facilitator.save by the time
  //    of its first change has its fields kept by the box: every input, select
  //    and textarea, by its id or its place, is kept as it changes and put back,
  //    with input and change events, once the page has loaded. A field or the
  //    page marked data-box-keep="off" is left alone. A page that uses storage
  //    is never restored over
  //  - navigator.clipboard.writeText and write (text), and execCommand("copy")
  //    (the text the page's own copy handler sets, else what is selected), hand
  //    the text to the board (page/copy), which copies it from its own window or
  //    shows it to be copied by hand. They resolve once it is copied
  // The board hears it only after the page's word, as a widget's requests do
  const PAGE_KIT = `
const early = [], waiting = new Map(); let n = 0, loaded = false, latest = null, used = false;
const post = m => parent.postMessage(m, '*');
addEventListener('load', () => { loaded = true; if (latest) { post(latest); latest = null; } for (const m of early.splice(0)) post(m); });
const ask = (method, params) => new Promise((resolve, reject) => {
  const id = 'k' + (++n).toString(36) + Math.random().toString(36).slice(2, 10);
  const timer = setTimeout(() => { if (waiting.delete(id)) reject(new DOMException('The board did not answer', 'NotAllowedError')); }, 90000);
  waiting.set(id, { resolve, reject, timer });
  const m = { jsonrpc: '2.0', id, method, params };
  if (loaded) post(m); else early.push(m);
});
addEventListener('message', e => {
  const m = e.data;
  if (e.source !== parent || !m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.id !== 'string' || !waiting.has(m.id)) return;
  const w = waiting.get(m.id); waiting.delete(m.id); clearTimeout(w.timer);
  if (m.error) w.reject(new DOMException(String(m.error.message || 'Not allowed'), 'NotAllowedError')); else w.resolve(m.result);
});
const state = { local: new Map(), fields: {} };
if (KEPT && typeof KEPT === 'object') {
  if (KEPT.local && typeof KEPT.local === 'object') for (const k of Object.keys(KEPT.local)) state.local.set(k, String(KEPT.local[k]));
  if (KEPT.fields && typeof KEPT.fields === 'object' && !Array.isArray(KEPT.fields)) state.fields = Object.assign({}, KEPT.fields);
}
const whole = () => JSON.stringify({ local: Object.fromEntries(state.local), fields: state.fields });
let last = whole(), told = 0;
const tell = () => {
  clearTimeout(told);
  told = setTimeout(() => {
    let text; try { text = whole(); } catch (_) { return; }
    if (text === last || new TextEncoder().encode(text).length > ${STORE_MAX - 4096}) return;
    last = text;
    const m = { jsonrpc: '2.0', method: 'page/store', params: { store: JSON.parse(text) } };
    if (loaded) post(m); else latest = m;
  }, 150);
};
const area = (map, remember) => {
  const changed = () => { if (remember) tell(); };
  const api = {
    getItem: k => map.has(String(k)) ? map.get(String(k)) : null,
    setItem: (k, v) => { map.set(String(k), String(v)); changed(); },
    removeItem: k => { map.delete(String(k)); changed(); },
    clear: () => { map.clear(); changed(); },
    key: i => { const a = [...map.keys()]; return i >= 0 && i < a.length ? a[i] : null; }
  };
  return new Proxy(api, {
    get: (t, p) => p === 'length' ? map.size : p in t ? t[p] : typeof p === 'string' && map.has(p) ? map.get(p) : undefined,
    set: (t, p, v) => { api.setItem(p, v); return true; },
    deleteProperty: (t, p) => { api.removeItem(p); return true; },
    has: (t, p) => p in t || map.has(p),
    ownKeys: () => [...map.keys()],
    getOwnPropertyDescriptor: (t, p) => map.has(p) ? { value: map.get(p), enumerable: true, configurable: true, writable: true } : undefined
  });
};
for (const [name, value] of [['localStorage', area(state.local, true)], ['sessionStorage', area(new Map(), false)]]) {
  for (const target of [window, typeof Window === 'function' ? Window.prototype : null]) {
    if (!target) continue;
    try { Object.defineProperty(target, name, { configurable: true, enumerable: true, get: () => { used = true; return value; } }); } catch (_) {}
  }
}
const FIELD = 'input:not([type=hidden]):not([type=file]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]):not([type=password]), select, textarea';
const off = e => !!(e && e.closest && e.closest('[data-box-keep=off]'));
const fields = () => [...document.querySelectorAll(FIELD)].filter(e => !off(e));
const key = (e, i) => e.id ? '#' + e.id : e.name ? '@' + e.name + ':' + i : ':' + i;
const val = e => e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.multiple ? [...e.selectedOptions].map(o => o.value) : e.value;
const put = (e, v) => {
  if (e.type === 'checkbox' || e.type === 'radio') { if (e.checked === !!v) return; e.checked = !!v; }
  else if (e.multiple) { const a = Array.isArray(v) ? v.map(String) : []; if (JSON.stringify(val(e)) === JSON.stringify(a)) return; for (const o of e.options) o.selected = a.includes(o.value); }
  else { if (e.value === String(v)) return; e.value = String(v); }
  e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
};
let mode = 0, restoring = false, deciding = 0, soon = 0;
const snap = () => { const f = {}; fields().forEach((e, i) => { f[key(e, i)] = val(e); }); state.fields = f; tell(); };
const later = ms => { clearTimeout(soon); soon = setTimeout(snap, ms); };
addEventListener('load', () => setTimeout(() => {
  const saved = state.fields;
  if (used || mode < 0 || !saved || !Object.keys(saved).length) return;
  restoring = true; mode = 1;
  try { fields().forEach((e, i) => { const k = key(e, i); if (Object.prototype.hasOwnProperty.call(saved, k)) put(e, saved[k]); }); } finally { restoring = false; }
}, 0));
for (const type of ['input', 'change']) addEventListener(type, e => {
  if (!e.isTrusted || restoring || mode < 0 || !e.target || !e.target.matches || !e.target.matches(FIELD) || off(e.target)) return;
  if (mode === 1) return later(200);
  if (!deciding) deciding = setTimeout(() => { mode = used || window[Symbol.for('facilitator.saved')] === true ? -1 : 1; if (mode === 1) snap(); }, 600);
}, true);
addEventListener('click', e => { if (mode === 1 && e.isTrusted) later(250); }, true);
const copyOut = t => ask('page/copy', { text: String(t == null ? '' : t).slice(0, 200000) }).then(() => undefined);
const refused = () => Promise.reject(new DOMException('Reading the clipboard is not allowed here', 'NotAllowedError'));
const board = {
  writeText: copyOut,
  write: items => { for (const it of items || []) if (it && it.types && it.types.includes('text/plain')) return it.getType('text/plain').then(b => b.text()).then(copyOut); return Promise.reject(new DOMException('Only text can be copied here', 'NotAllowedError')); },
  readText: refused, read: refused, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true
};
const standIn = target => { try { Object.defineProperty(target, 'clipboard', { configurable: true, enumerable: true, get: () => board }); } catch (_) {} };
if (typeof Navigator === 'function') standIn(Navigator.prototype);
if (navigator.clipboard !== board) standIn(navigator);
let box = null;
for (const P of [typeof HTMLTextAreaElement === 'function' ? HTMLTextAreaElement.prototype : null, typeof HTMLInputElement === 'function' ? HTMLInputElement.prototype : null]) {
  if (!P) continue;
  for (const name of ['select', 'setSelectionRange']) {
    const real = P[name]; if (typeof real !== 'function') continue;
    Object.defineProperty(P, name, { configurable: true, writable: true, value: function () { box = this; return real.apply(this, arguments); } });
  }
}
const real = Document.prototype.execCommand;
Object.defineProperty(Document.prototype, 'execCommand', { configurable: true, writable: true, value: function execCommand(c) {
  if (String(c).toLowerCase() !== 'copy') return real.apply(this, arguments);
  let text = '';
  try {
    const dt = new DataTransfer(), ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
    (document.activeElement || document.body).dispatchEvent(ev);
    if (ev.defaultPrevented) text = dt.getData('text/plain');
  } catch (_) {}
  const picked = e => e && typeof e.selectionStart === 'number' && e.selectionEnd > e.selectionStart;
  const held = picked(document.activeElement) ? document.activeElement : picked(box) ? box : null;
  if (!text && held) text = held.value.slice(held.selectionStart, held.selectionEnd);
  if (!text) text = String(getSelection() || '');
  if (!text) return false;
  copyOut(text).catch(() => {});
  return true;
} });
`;
  // PAGE_CHECK: what the board's check (judge) asks of a page, run ahead of the
  // agent's script in a hidden copy of it at one width: how far the page runs
  // past its frame and what does, how many of its controls are small, its
  // parts under 40 px wide and over 80, what stands past the edge, whether it
  // is empty, and what failed to load or threw. It says it once, 700 ms after
  // the page has loaded, as the word, a space, "check" and the JSON. The board
  // cannot look inside a sealed frame, so a page that lied in it could make the
  // check pass: the check guards against honest mistakes, and the seal is as
  // it was
  const PAGE_CHECK = `
const R = { errors: [], res: [], csp: [] };
const add = (a, v) => { if (a.length < 6) a.push(v); };
addEventListener('error', e => {
  if (e instanceof ErrorEvent) add(R.errors, String(e.message).slice(0, 140));
  else if (e.target && e.target !== window && e.target.tagName) add(R.res, e.target.tagName.toLowerCase() + ' ' + String(e.target.currentSrc || e.target.src || e.target.href || '').slice(0, 80));
}, true);
addEventListener('unhandledrejection', e => add(R.errors, 'unhandled rejection ' + String(e.reason && (e.reason.message || e.reason.name) || e.reason).slice(0, 120)));
document.addEventListener('securitypolicyviolation', e => add(R.csp, [e.effectiveDirective, String(e.blockedURI).slice(0, 80)]));
const CTL = 'button, select, input:not([type=hidden]), textarea, [role=button], a[href], summary';
const shown = e => { if (!e.getClientRects().length) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
const nm = e => { const c = typeof e.className === 'string' ? e.className : (e.className && e.className.baseVal) || ''; return e.tagName.toLowerCase() + (e.id ? '#' + e.id.slice(0, 24) : '') + (c.trim() ? '.' + c.trim().split(' ')[0].slice(0, 24) : ''); };
const report = () => {
  const d = document.documentElement, b = document.body || d, W = innerWidth, H = innerHeight;
  const els = [...b.querySelectorAll('*')].slice(0, 4000);
  const sty = new Map(), S = e => { let s = sty.get(e); if (!s) { s = getComputedStyle(e); sty.set(e, s); } return s; };
  const seen = new Map(), V = e => { if (!seen.has(e)) seen.set(e, shown(e)); return seen.get(e); };
  const clip = new Map();
  const clipped = e => { if (clip.has(e)) return clip.get(e); const p = e.parentElement; let r = false; if (p && p !== b && p !== d) { const s = S(p); r = s.overflowX !== 'visible' || s.position === 'fixed' || clipped(p); } clip.set(e, r); return r; };
  const fixedIn = e => { for (let p = e; p && p !== b; p = p.parentElement) if (S(p).position === 'fixed') return true; return false; };
  const sx = scrollX, causes = [], fixedCut = [], small = [], narrow = [], wide = {};
  let fixed = 0, sticky = 0, cutLeft = 0, scrollers = 0, ctls = 0, ctl44 = 0;
  els.forEach((e, i) => {
    if (!V(e)) return;
    const r = e.getBoundingClientRect(), s = S(e), t = e.tagName.toLowerCase();
    if (s.position === 'fixed') { fixed++; if (r.right > W + 2 || r.left < -2) fixedCut.push(nm(e)); }
    if (s.position === 'sticky') sticky++;
    if (r.width > 0 && r.right + sx > W + 1 && !clipped(e) && !fixedIn(e)) {
      const p = e.parentElement, pr = p && p !== b ? p.getBoundingClientRect() : null;
      if (!pr || pr.right + sx <= W + 1 || clipped(p)) causes.push([nm(e), Math.round(r.width), Math.round(r.right + sx - W)]);
    }
    if (r.width > 0 && r.left + sx < -2 && !clipped(e) && !fixedIn(e) && s.position !== 'absolute') cutLeft++;
    if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && (s.overflowX === 'auto' || s.overflowX === 'scroll')) scrollers++;
    let kind = /^(canvas|svg|img|video)$/.test(t) && !(t === 'svg' && e.parentElement && e.parentElement.closest('svg')) ? 'p' : /^(input|select|textarea|button)$/.test(t) ? 'c' : '';
    if (!kind && s.display !== 'inline' && !(e instanceof SVGElement)) for (const c of e.childNodes) if (c.nodeType === 3 && c.data.trim().length >= 4) { kind = 't'; break; }
    if (kind && r.width < 40 && narrow.length < 40) narrow.push([i, kind, Math.round(r.width), nm(e)]);
    if (kind && r.width >= 80 && Object.keys(wide).length < 300) wide[i] = kind;
    if (e.matches(CTL) && !(t === 'input' && e.type === 'range')) { ctls++; if (r.height < 44) { ctl44++; if (small.length < 4) small.push([nm(e), Math.round(r.width), Math.round(r.height)]); } }
  });
  causes.sort((a, z) => z[2] - a[2]);
  const text = (b.innerText || '').trim().length;
  let area = 0;
  for (const e of b.querySelectorAll('canvas, svg, img, video')) if (shown(e)) { const r = e.getBoundingClientRect(); area += r.width * r.height; }
  const all = b.querySelectorAll('button, select, input:not([type=hidden]), textarea').length;
  const rg = document.createRange(); rg.selectNodeContents(b);
  const bs = getComputedStyle(b), num = v => parseFloat(v) || 0;
  const height = Math.ceil(rg.getBoundingClientRect().bottom + scrollY + num(bs.paddingBottom) + num(bs.borderBottomWidth) + num(bs.marginBottom));
  return { W, H, spill: Math.max(d.scrollWidth, b.scrollWidth) - W, causes: causes.slice(0, 4), fixedCut: fixedCut.slice(0, 3), cutLeft, fixed, sticky, scrollers,
    ctls, ctl44, small, narrow, wide, empty: text === 0 && area < 400 && all === 0, height,
    errors: R.errors, res: R.res, csp: R.csp };
};
addEventListener('load', () => setTimeout(() => {
  let r; try { r = report(); } catch (err) { r = { fail: String(err && err.message || err).slice(0, 100) }; }
  parent.postMessage(W + ' check ' + JSON.stringify(r), '*');
}, 700));
`;
  // the places a page is checked at, each drawn as the board draws it there: the
  // phone's drawer (tall) at the width it opens at on a 390 px phone, the Mac's
  // box at its narrowest, at its widest beside the card, and expanded. A page
  // that says its design width (<meta name="box" content="width=N">) is checked
  // at that width alone, the Mac's way
  const CHECK_PLACES = [
    { place: "phone340", width: 340, tall: true, sized: false, height: 700 },
    { place: "mac205", width: 205, tall: false, sized: true, height: 600 },
    { place: "mac386", width: 386, tall: false, sized: true, height: 600 },
    { place: "mac1296", width: 1296, tall: false, sized: true, height: 800 },
  ];
  // a page that says it is wide on purpose (<meta name="box" content="width=N">,
  // N from DESIGN_MIN to DESIGN_MAX) is laid out at N and shown shrunk to fit its
  // box, as a picture is: a copy of the board, a wide mock. Flip DESIGN_FIT to
  // false to show it at its true size instead, with the box scrolling sideways
  const DESIGN_MIN = 360, DESIGN_MAX = 2000;
  const DESIGN_FIT = true;
  // the width a page is laid out at in a box room wide, and how much of its own
  // size it is drawn at: a page with no design width at the room's width, whole;
  // with one, at that width or the room's if that is wider, shrunk by room over
  // that when fitting, and drawn whole (the box scrolling) when not
  function designLaid(design: number, room: number) {
    return design > 0 ? Math.max(design, room) : room;
  }
  function designScale(design: number, room: number) {
    return design > 0 && DESIGN_FIT && room > 0 ? room / designLaid(design, room) : 1;
  }
  // the board's verdict on a page from what each hidden copy said (PAGE_CHECK):
  // reports by place, null for a copy that never answered, and the page's
  // design width or 0. refuse: the faults that are always refused, each
  // {code, text, fix}; warn: what looks off and is posted all the same, each
  // {code, text}. Four faults are refused, because the page is then broken
  // whatever its purpose: the whole page runs past the box at the phone's or
  // the Mac's usual width (or past its own design width), the page is empty at
  // every width, a script, stylesheet, picture or sound cannot load because the
  // box is sealed (a relative or outside address), and a page over 1 MiB (the
  // server's own refusal). Anything else, a small button, a part past the
  // edge, narrow parts, a spill only in the narrowest Mac box, is a warning.
  // The words are drafts
  function judge(reports: Record<string, MagicCheckReport | null | undefined>, design = 0): MagicVerdict {
    const refuse: MagicFinding[] = [], warn: MagicFinding[] = [];
    const seen = Object.keys(reports).filter(k => reports[k] && !reports[k]!.fail);
    const at = (k: string) => reports[k] && !reports[k]!.fail ? reports[k]! : null;
    const px = (n: number) => Math.round(n) + " px";
    const names = (r: MagicCheckReport) => r.causes.slice(0, 3).map(c => c[0] + " " + px(c[1]) + " wide").join(", ");
    if (!seen.length) {
      warn.push({ code: "unseen", text: "The check could not draw this page, so it was not checked." });
      return { ran: false, refuse, warn, seen };
    }
    // the whole page past the box
    const wide = design > 0 ? ["design"] : ["phone340", "mac386"];
    const spilled = wide.filter(k => (at(k)?.spill ?? 0) > 4);
    if (spilled.length) {
      const k = spilled[0], r = at(k)!;
      const where = design > 0 ? "the width it says it is (" + px(design) + ")" : k === "phone340" ? "the phone's box (340 px)" : "the Mac's box (386 px)";
      refuse.push({ code: "spill",
        text: "The whole page is wider than " + where + ": it runs " + px(r.spill) + " past the edge" + (r.causes.length ? " (" + names(r) + ")" : "") + ".",
        fix: design > 0 ? "Narrow the part that sticks out, or raise width in <meta name=\"box\" content=\"width=" + design + "\">."
          : "Let the part that sticks out wrap or shrink. A table, timeline or keyboard that is wide on purpose scrolls inside its own frame with data-box=\"scroll\" on it. A page that is wide as a whole, such as a copy of the board, says so with <meta name=\"box\" content=\"width=1440\"> in its head, and the box shows it shrunk to fit." });
    }
    // empty everywhere
    if (seen.every(k => at(k)!.empty)) {
      refuse.push({ code: "empty", text: "The page shows nothing: no words, no pictures, no controls.",
        fix: "A page that loads its own script or styles from a file or an address shows nothing here, since the box is sealed. Put everything inline in the one file." });
    }
    // what the seal stops loading. A stylesheet from a font host (a Google
    // Fonts link) brings only fonts, and the page falls back to its own, so it
    // is an outside font, warned of below, and not refused
    const fontSheet = (dir: string, uri: string) => /^style-src/.test(dir) &&
      /^https?:\/\/(fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net|fonts\.cdnfonts\.com|api\.fontshare\.com)([/?#]|$)/i.test(uri);
    const blocked: string[] = [];
    for (const k of seen) for (const [dir, uri] of at(k)!.csp || [])
      if (/^(script-src|style-src|img-src|media-src)/.test(dir) && !/^(eval|inline|data|blob|about)/.test(uri) && !fontSheet(dir, uri) && !blocked.includes(uri)) blocked.push(uri);
    if (blocked.length) {
      refuse.push({ code: "sealed", text: "Part of the page cannot load, because the box is sealed and loads nothing by an address: " + blocked.slice(0, 3).join(", ") + ".",
        fix: "Put scripts and styles inline in the page, and pictures as data: addresses. The box allows no outside script, style, picture or sound." });
    }
    // warnings, each once, with the place it is worse at
    const phone = at("phone340") || at(seen[0])!;
    const tight = at("mac205");
    if (!spilled.length && design === 0 && tight && tight.spill > 4)
      warn.push({ code: "narrow", text: "In the Mac's narrowest box (205 px wide) the page runs " + px(tight.spill) + " past the edge" + (tight.causes.length ? " (" + names(tight) + ")" : "") + " and scrolls sideways there. It fits at 340 and 386 px." });
    for (const k of design > 0 ? ["design"] : ["phone340", "mac386"]) {
      const r = at(k);
      if (r && r.spill > 0 && r.spill <= 4) { warn.push({ code: "tiny", text: "The page runs " + px(r.spill) + " past the edge at " + r.W + " px wide." }); break; }
    }
    // parts squeezed on the phone, narrow there and wide in the widest box
    const widest = at("mac1296") || at("design");
    if (phone && widest) {
      const gone = phone.narrow.filter(([i, kind]) => widest.wide[String(i)] === kind).map(p => p[3]);
      if (gone.length) warn.push({ code: "squeezed", text: gone.length + " part" + (gone.length === 1 ? " is" : "s are") + " squeezed under 40 px wide at " + phone.W + " px, though " + (gone.length === 1 ? "it is" : "they are") + " wide in a large box: " + gone.slice(0, 4).join(", ") + "." });
    }
    if (phone && phone.ctl44 > 0)
      warn.push({ code: "taps", text: phone.ctl44 + " of " + phone.ctls + " controls are under 44 px tall (smallest: " + phone.small.slice(0, 3).map(s => s[0] + " " + s[1] + " by " + s[2]).join(", ") + "). A finger needs about 44 px." });
    if (phone && phone.fixed + phone.sticky > 0 && design === 0)
      warn.push({ code: "fixed", text: phone.fixed + phone.sticky + " fixed or sticky part" + (phone.fixed + phone.sticky === 1 ? "" : "s") + ": on the phone the box scrolls, so such a part leaves the screen." });
    const cut = [...new Set(seen.flatMap(k => at(k)!.fixedCut))].slice(0, 3);
    if (cut.length || (phone && phone.cutLeft > 0)) warn.push({ code: "edge", text: "Parts stand past the box's edge where they cannot be scrolled to" + (cut.length ? ": " + cut.join(", ") : "") + "." });
    // a height that follows the box: the page's height is its frame's in two frames of different heights
    const follows = seen.filter(k => at(k)!.height === at(k)!.H && at(k)!.H > 0);
    if (new Set(follows.map(k => at(k)!.H)).size >= 2) warn.push({ code: "height", text: "The page's height follows the box's (a full-height layout), so it may grow without end on the phone. Give it a height of its own." });
    const errors = [...new Set(seen.flatMap(k => at(k)!.errors))];
    if (errors.length) warn.push({ code: "error", text: "The page raised an error as it loaded: " + errors[0] + (errors.length > 1 ? " (and " + (errors.length - 1) + " more)" : "") + "." });
    const loads = seen.flatMap(k => (at(k)!.csp || []).filter(([dir, uri]) => fontSheet(dir, uri) || !/^(script-src|style-src|img-src|media-src)/.test(dir))
      .map(([dir, uri]) => fontSheet(dir, uri) ? "font" : dir.replace(/-src.*/, "")));
    if (loads.length) warn.push({ code: "outside", text: "The page asks for " + [...new Set(loads)].join(", ") + " from outside, which the box does not allow." });
    if (design > 0 && phone) {
      const share = Math.round(100 * Math.min(1, 340 / design));
      warn.push({ code: "scaled", text: "The page is shown shrunk to fit its box (about " + share + " percent of its size at 340 px wide). Expanding the box shows it larger." });
    }
    const cap = (r: MagicFinding) => ({ ...r, text: r.text.slice(0, 400) });
    return { ran: true, refuse: refuse.map(cap), warn: warn.map(cap).slice(0, 12), seen };
  }
  // readTitles: the card titles written between [[ and ]] in a run of text, as a reply reads
  // them (card-markdown.ts: CARD_LINK, cardLinkParts, and CARD_FORM for new::) and as the
  // server reads a page (server.py, _page_ref_scan): a title may hold brackets that come in
  // pairs and is cut at the first bar, with a backslash before the bar and the spaces and tabs
  // before it dropped, and the short words after it with the spaces and tabs before them
  // dropped. new:: right before a title (not after a letter or a digit) is read and dropped, and
  // said as `marked`; the other forms are no forms in a page. A page has no backslash escape.
  // [[[Title]]] is the link to Title with a [ and a ] around it, unless has(title) says the
  // page holds a card by that title with its brackets. Each match is {from, start, end, title,
  // label, marked}: from is where the drawing starts (the new:: when it is there), start where
  // [[ is, end past ]]. The page runs this very function (its source text goes into the page,
  // pageDoc), so the unit tests and the page read the same way. It uses nothing outside itself
  function readTitles(text: string, has?: ((title: string) => boolean) | null) {
    const link = /\[\[((?:[^\[\]\n]|\[[^\[\]\n]*\](?!\())+)\]\]/y;
    const plain = /\[\[[^\[\]\n]+\]\]/y;
    const form = /new::[ \t]*(?=\[\[)/iy;
    const part = (inner: string) => {
      const bar = inner.indexOf("|");
      if (bar < 0) return inner ? { title: inner, label: "" } : null;
      let title = inner.slice(0, bar);
      if (title.endsWith("\\")) title = title.slice(0, -1);
      title = title.replace(/[ \t]+$/, "");
      return title ? { title, label: inner.slice(bar + 1).replace(/^[ \t]+/, "") } : null;
    };
    const at = (i: number) => {
      link.lastIndex = i;
      const m = link.exec(text);
      const p = m ? part(m[1]) : null;
      if (!m || !p) return null;
      if (m[1].startsWith("[")) {
        plain.lastIndex = i + 1;
        if (plain.test(text) && !(has && has(p.title))) return null;
      }
      return { end: i + m[0].length, title: p.title, label: p.label };
    };
    const out: { from: number; start: number; end: number; title: string; label: string; marked: boolean }[] = [];
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === "n" || c === "N") {
        if (!(i && /[\p{L}\p{N}]/u.test(text[i - 1]))) {
          form.lastIndex = i;
          const f = form.exec(text);
          const m = f ? at(i + f[0].length) : null;
          if (f && m) { out.push({ from: i, start: i + f[0].length, end: m.end, title: m.title, label: m.label, marked: true }); i = m.end; continue; }
        }
      } else if (c === "[" && text[i + 1] === "[") {
        const m = at(i);
        if (m) { out.push({ from: i, start: i, end: m.end, title: m.title, label: m.label, marked: false }); i = m.end; continue; }
      }
      i++;
    }
    return out;
  }
  // PAGE_LINKS: the card titles a page names, drawn as links where the page's own words are.
  // Run after the kit and ahead of the agent's script, with LINKS ({title: {now}} for a card,
  // {title: 0} for a title no card has yet, never an id) and readTitles. Once the page has
  // loaded, and after each change its script makes to it, every title in LINKS found in the
  // text outside script, style, textarea, code, pre, title, svg, math, anything editable and
  // anything marked data-box-links="off" is drawn as a span (role="link", tabindex="0",
  // data-box-card holding the title, the short words or the card's current title as its words,
  // and title holding the card's own title when short words are shown); a waiting one is a
  // span[data-box-wait] that does nothing. Every other [[ ]] stays as typed. A plain click
  // (no key held, outside a selection) or Enter on a focused link asks the board to open the
  // title (page/open); the board checks everything and opens the card. A weak sheet in the
  // board's link colour (--cardlink) that any rule of the page beats
  const PAGE_LINKS = `
try {
  const own = Object.prototype.hasOwnProperty;
  const SKIP = 'script, style, textarea, code, pre, title, svg, math, [contenteditable], [data-box-links=off], [data-box-card], [data-box-wait]';
  const has = t => own.call(LINKS, t);
  const sheet = document.createElement('style');
  sheet.textContent = ':where([data-box-card]){color:#5535CC;text-decoration:none;cursor:pointer}:where([data-box-wait]){color:color-mix(in srgb,#5535CC 55%,transparent);text-decoration:none}';
  (document.head || document.documentElement).append(sheet);
  const span = m => {
    const one = LINKS[m.title], e = document.createElement('span');
    if (one) {
      const now = typeof one.now === 'string' && one.now ? one.now : m.title;
      e.setAttribute('role', 'link'); e.tabIndex = 0; e.setAttribute('data-box-card', m.title);
      e.textContent = m.label || now;
      if (m.label) e.title = now;
    } else { e.setAttribute('data-box-wait', ''); e.textContent = m.label || m.title; }
    return e;
  };
  const draw = () => {
    const root = document.body || document.documentElement;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.indexOf('[[') >= 0 && n.parentElement && !n.parentElement.closest(SKIP)) nodes.push(n);
    for (const n of nodes) {
      try {
        const found = readTitles(n.nodeValue, has).filter(m => has(m.title));
        if (!found.length) continue;
        const frag = document.createDocumentFragment();
        let at = 0;
        for (const m of found) {
          if (m.from > at) frag.append(n.nodeValue.slice(at, m.from));
          frag.append(span(m));
          at = m.end;
        }
        if (at < n.nodeValue.length) frag.append(n.nodeValue.slice(at));
        n.replaceWith(frag);
      } catch (_) {}
    }
  };
  let timer = 0;
  const watch = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(run, 0); });
  const run = () => {
    watch.disconnect();
    try { draw(); } catch (_) {}
    watch.observe(document, { childList: true, subtree: true, characterData: true });
  };
  addEventListener('load', run);
  let seq = 0;
  const ask = title => {
    try { parent.postMessage({ jsonrpc: '2.0', id: 'open' + (++seq) + Math.random().toString(36).slice(2, 10).padEnd(8, '0'), method: 'page/open', params: { title } }, '*'); } catch (_) {}
  };
  addEventListener('click', e => {
    try {
      const a = e.target && e.target.closest && e.target.closest('[data-box-card]');
      if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const picked = getSelection();
      if (picked && !picked.isCollapsed && a.contains(picked.anchorNode)) return;
      e.preventDefault(); ask(a.getAttribute('data-box-card'));
    } catch (_) {}
  }, true);
  addEventListener('keydown', e => {
    try {
      const a = document.activeElement;
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !a || !a.hasAttribute || !a.hasAttribute('data-box-card')) return;
      e.preventDefault(); ask(a.getAttribute('data-box-card'));
    } catch (_) {}
  }, true);
} catch (_) {}
`;
  // word: when given, the page tells the board it is still itself each time it
  // finishes loading, by posting the word to it. A page that has tried to send
  // its frame elsewhere (which its holder refuses, holderDoc) loads without
  // saying it, and the board puts the page back.
  // sized: the page says its own height too (PAGE_HEIGHT), and relays the
  // board's keys a sealed frame keeps (PAGE_BACK, PAGE_CREATE, PAGE_ESCAPE) and
  // scrolls and says its keys for control+S (PAGE_SCROLL); the Mac's box asks
  // for it. tall: the page says its height, Escape and the kind of each key
  // (PAGE_TRAIL) and nothing more, for the phone's drawer, which lays the page
  // out that tall and scrolls the box, holds the page still in its frame
  // (STILL) and keeps a second tap from zooming (TAPS). widget: the page is a widget and is given its way to talk with the
  // board (WIDGET), after the word, so the word is said first on load. every page with a word goes quiet while the board
  // keeps it out of sight (PAGE_HUSH) and says whether audio or video in it is playing (PAGE_PLAYING)
  // options: links, the cards the page names ({title: {now} or 0}, PAGE_LINKS; with none the
  // document is the one a page that names no card always had), store, what the board kept of
  // the page last time ({local, fields}, PAGE_KIT), and check, a hidden copy for the board's check (PAGE_CHECK) which
  // says what it measured instead of being kept. Every page with a word gets the
  // kit (BASE for every page, PAGE_KIT for its storage, fields and copying)
  function pageDoc(html: unknown, word?: string, sized?: boolean, tall?: boolean, widget?: boolean, options?: MagicPageOptions) {
    const W = JSON.stringify(String(word)).replace(/</g, "\\u003c");
    const told = PAGE_HUSH + PAGE_PLAYING + (sized ? PAGE_BACK + PAGE_CREATE + PAGE_ESCAPE + PAGE_HEIGHT + PAGE_SCROLL + PAGE_DRAWN : tall ? PAGE_HEIGHT + PAGE_ESCAPE + PAGE_TRAIL : "");
    const hello = word ? '<script>addEventListener("load", () => parent.postMessage(' + W + ', "*"))' +
      (told ? ';(() => { const W = ' + W + '; ' + told + ' })()' : "") + (widget ? ";" + WIDGET : "") + '</script>' : "";
    const kept = options && options.store && typeof options.store === "object" ? options.store : {};
    const kit = word ? '<script>(() => { const KEPT = ' + JSON.stringify(kept).replace(/</g, "\\u003c") + '; ' + PAGE_KIT + ' })()</script>' +
      (options && options.check ? '<script>(() => { const W = ' + W + '; ' + PAGE_CHECK + ' })()</script>' : "") : "";
    const links = word && options && options.links && typeof options.links === "object" && Object.keys(options.links).length ? options.links : null;
    const drawn = links ? '<script>(() => { const LINKS = ' + JSON.stringify(links).replace(/</g, "\\u003c") + '; ' + readTitles.toString() + '\n' + PAGE_LINKS + ' })()</script>' : "";
    return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + PAGE_POLICY + '">' +
      '<meta name="referrer" content="no-referrer">' + (sized ? CALM : tall ? TAPS + STILL : "") + BASE + '<script>' + KEYS_GUARD + ZOOM_GUARD + '</script>' + hello + kit + drawn +
      String(html == null ? "" : html);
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
      'if (e.source === f.contentWindow && e.data !== true) {' +
      'const u = navigator.userActivation, d = e.data;' +
      'if (d && d.method === "page/open" && !(u && u.isActive)) return;' +
      'parent.postMessage(d, "*", [...e.ports]); }' +
      'else if (e.source === parent && f.contentWindow) f.contentWindow.postMessage(e.data, "*", [...e.ports]); });' +
      'f.addEventListener("load", () => parent.postMessage(true, "*"));' +
      'f.srcdoc = ' + P + '; document.body.append(f); })();</script>';
  }
  // a website runs as itself, on its own origin, which is never the board's;
  // its frame is credentialless, so the person's cookies, storage and saved
  // passwords stay out of it, and it may not open windows or move the board
  const SITE_SANDBOX = "allow-scripts allow-same-origin allow-forms";
  root.MagicBox = { TALL, WIDE, SHAPE, GAP, place, fit: fitRoom, BIG, grow, PAGE_SANDBOX, PAGE_POLICY, KEYS_GUARD, ZOOM_GUARD, PAGE_HUSH, PAGE_PLAYING, WIDGET, BASE, PAGE_KIT, PAGE_LINKS, readTitles, PAGE_CHECK, STORE_MAX,
    CHECK_PLACES, DESIGN_MIN, DESIGN_MAX, DESIGN_FIT, designLaid, designScale, judge, pageDoc, holderDoc, SITE_SANDBOX };
})(globalThis);
