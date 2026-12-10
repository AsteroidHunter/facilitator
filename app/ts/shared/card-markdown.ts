/*
 * The card views share this deliberately small Markdown renderer. It accepts
 * only the syntax the card UI promises, escapes every other byte, and keeps all
 * URL policy in safeLinkTarget and safeImageTarget. Nothing from card text is
 * ever copied into an HTML attribute without passing through escapeAttribute.
 */
(function installCardMarkdown(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CardMarkdown = api;
})(typeof globalThis === "object" ? globalThis : this, function cardMarkdownFactory(): CardMarkdownApi {
  "use strict";

  const COPY_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
  const COPIED_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5 10 18.5 20 6"/></svg>';
  // the download button on a picture: an arrow down onto a line, drawn like the copy icon
  const DOWNLOAD_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M5 20h14"/></svg>';
  const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const MAX_BLOCK_DEPTH = 32;

  const ATTACHMENT_TYPES = Object.freeze<Record<string, string[]>>({
    png: ["image", "image/png"], jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"],
    gif: ["image", "image/gif"], webp: ["image", "image/webp"], svg: ["image", "image/svg+xml"],
    mp4: ["video", "video/mp4"], m4v: ["video", "video/x-m4v"], mov: ["video", "video/quicktime"],
    webm: ["video", "video/webm"], ogv: ["video", "video/ogg"],
    mp3: ["audio", "audio/mpeg"], m4a: ["audio", "audio/mp4"], aac: ["audio", "audio/aac"],
    wav: ["audio", "audio/wav"], ogg: ["audio", "audio/ogg"], oga: ["audio", "audio/ogg"],
    opus: ["audio", "audio/ogg"], weba: ["audio", "audio/webm"],
    pdf: ["document", "application/pdf"], doc: ["document", "application/msword"],
    docx: ["document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    txt: ["document", "text/plain"], log: ["document", "text/plain"], md: ["document", "text/markdown"],
    csv: ["document", "text/csv"], json: ["document", "application/json"],
  });
  const ATTACHMENT_ACCEPT = Object.keys(ATTACHMENT_TYPES).map(ext => "." + ext).join(",") +
    "," + [...new Set(Object.values(ATTACHMENT_TYPES).map(info => info[1]))].join(",");
  const MAX_ATTACHMENT_SIZE = 100 * 1024 * 1024;

  function attachmentInfo(name: unknown) {
    const ext = /\.([a-z0-9]+)$/i.exec(String(name))?.[1].toLowerCase();
    const info = Object.hasOwn(ATTACHMENT_TYPES, ext) ? ATTACHMENT_TYPES[ext!] : null;
    return info ? { ext, kind: info[0], type: info[1] } as AttachmentInfo : null;
  }

  function attachmentFile(file: { name?: string; type?: string; size: number }) {
    let name = file.name || "attachment";
    let info = attachmentInfo(name);
    // Clipboard files sometimes have a MIME type but no extension.
    if (!info && !/\.[^.]+$/.test(name)) {
      const type = ({ "audio/x-wav": "audio/wav", "audio/x-m4a": "audio/mp4" } as Record<string, string>)[file.type!] || file.type;
      const ext = Object.keys(ATTACHMENT_TYPES).find(ext => ATTACHMENT_TYPES[ext][1] === type);
      if (ext) { name += "." + ext; info = attachmentInfo(name); }
    }
    const error = !info ? "Unsupported file type. Choose an image, video, audio, PDF, Word or text file (.log, .txt, .md, .csv, .json)." :
      file.size > MAX_ATTACHMENT_SIZE ? "File is too large. The limit is 100 MiB per file." :
      file.size === 0 ? "The file is empty." : "";
    return { ...info, name, error };
  }

  function escapeHTML(value: unknown) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, ch => ESCAPES[ch]);
  }

  // Kept separate by name so every attribute construction is easy to audit.
  function escapeAttribute(value: unknown) {
    return escapeHTML(value);
  }

  // Whether a press on a waiting title could make its card: the server (POST /create once=1) refuses a
  // title over 80 characters and one that asks for an Omni ticket (its _omni_entry: the words are
  // exactly omni, omni card or omni ticket, the last two with one number N or #N).
  function waitMakeable(title: string) {
    if (title.length > 80) return false;
    const words = new Set(title.toLowerCase().split(/\s+/).filter(Boolean));
    if (!words.has("omni")) return true;
    words.delete("omni");
    let kinds = 0, numbers = 0;
    for (const word of words) {
      if (word === "card" || word === "ticket") kinds += 1;
      else if (/^#?[1-9][0-9]*$/.test(word) && Number(word.replace("#", "")) <= Number.MAX_SAFE_INTEGER) numbers += 1;
      else return true;
    }
    return !(kinds <= 1 && numbers <= (kinds ? 1 : 0));
  }

  function unwrapTarget(raw: unknown) {
    let value = String(raw == null ? "" : raw).trim();
    if (value.startsWith("<") && value.endsWith(">")) value = value.slice(1, -1).trim();
    return value;
  }

  function safeLinkTarget(raw: unknown) {
    const value = unwrapTarget(raw);
    if (!value || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
    if (value[0] === "#" && !/\s/.test(value)) return value;
    try {
      if (/^https?:\/\//i.test(value)) {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
      }
      if (/^\/(?!\/)/.test(value)) {
        const base = new URL("http://facilitator.invalid/");
        const parsed = new URL(value, base);
        if (parsed.origin !== base.origin) return null;
        return parsed.pathname + parsed.search + parsed.hash;
      }
    } catch (_) {}
    return null;
  }

  // Cards have always auto-rendered only files uploaded to this Facilitator.
  // Markdown images keep that boundary. Remote, data, and traversal targets are
  // left as text, which also means the renderer never makes a third-party fetch.
  function safeImageTarget(raw: unknown) {
    const value = unwrapTarget(raw);
    if (!value || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
    try {
      const base = new URL("http://facilitator.invalid/");
      const parsed = new URL(value, base);
      if (parsed.origin !== base.origin || !parsed.pathname.startsWith("/uploads/") ||
          parsed.pathname === "/uploads/") return null;
      return parsed.pathname + parsed.search + parsed.hash;
    } catch (_) {
      return null;
    }
  }

  // The button that saves the picture before it. name: the file name it saves
  // under, for a picture whose address has none (a box's picture).
  function downloadButton(name?: string) {
    return '<button type="button" class="dlbtn" aria-label="download image" data-tip="Download Image"' +
      (name ? ' data-name="' + escapeAttribute(name.slice(0, 80)) + '"' : "") + ">" + DOWNLOAD_ICON + "</button>";
  }

  // A picture is drawn as itself in a wrapper that is exactly its box, with the
  // button that saves it at the box's top right corner (the copy button of a code
  // block, in the same style). A picture that is the label of a link is drawn
  // bare: a press on a button inside a link would be the link's.
  function pictureHTML(href: string, alt: string) {
    const picture = '<img class="shot" src="' + href + '" alt="' + escapeAttribute(alt) + '">';
    return inLink ? picture : '<span class="shotwrap">' + picture + downloadButton() + "</span>";
  }

  function renderAttachment(raw: string, alt = "", imageSyntax = false) {
    const target = safeImageTarget(raw);
    if (!target) return escapeHTML(raw);
    let name;
    try { name = decodeURIComponent(target.split(/[?#]/)[0].split("/").pop()!); }
    catch (_) { name = target.split(/[?#]/)[0].split("/").pop()!; }
    const info = attachmentInfo(name);
    const href = escapeAttribute(target);
    if (info?.kind === "image" || (!info && imageSyntax)) return pictureHTML(href, alt);
    const label = escapeHTML(name.replace(/^\d{13,19}-/, ""));
    if (!info) return '<a href="' + href + '" target="_blank" rel="noopener">' + label + '</a>';
    // No Open and Download links under the name: the person found them not
    // needed. A player is the way into audio and video; a document's own name
    // is its link, as any other uploaded file's is.
    if (info.kind !== "audio" && info.kind !== "video")
      return '<span class="attachment attachment-' + info.kind + '"><a class="attachment-name" href="' + href +
        '" target="_blank" rel="noopener">' + label + '</a></span>';
    const media = '<' + info.kind + ' controls preload="metadata"' + (info.kind === "video" ? ' playsinline' : '') +
      ' src="' + href + '"></' + info.kind + '>';
    return '<span class="attachment attachment-' + info.kind + '">' + media +
      '<span class="attachment-name">' + label + '</span></span>';
  }

  // Build all bracket and parenthesis relationships once per inline run. A
  // failed [label](target) must be constant-time at each byte; rescanning the
  // remaining string for every unmatched [ made malformed input quadratic.
  function inlineStructure(text: string): MarkdownStructure {
    const escaped = new Uint8Array(text.length);
    let slashes = 0;
    for (let i = 0; i < text.length; i++) {
      escaped[i] = slashes % 2;
      slashes = text[i] === "\\" ? slashes + 1 : 0;
    }

    const nextBracket = new Int32Array(text.length + 1);
    nextBracket.fill(-1);
    let nearest = -1;
    for (let i = text.length - 1; i >= 0; i--) {
      if (text[i] === "]" && !escaped[i]) nearest = i;
      nextBracket[i] = nearest;
    }

    const parenClose = new Int32Array(text.length);
    parenClose.fill(-1);
    const stack = [];
    for (let i = 0; i < text.length; i++) {
      if (escaped[i]) continue;
      if (text[i] === "(") stack.push(i);
      else if (text[i] === ")" && stack.length) parenClose[stack.pop()!] = i;
    }
    return { escaped, nextBracket, parenClose };
  }

  // CommonMark's flanking rules for an emphasis marker, read off the whole run
  // of that marker the position stands in: a run opens only with no space after
  // it and closes only with no space before it (a mark beside it asks for a
  // space or a mark on its other side), so a star with a space on its inner
  // side ("2 * 3 * 4", "** a **") is the character it was typed as, as the
  // composer draws it
  const PUNCTUATION = /[\p{P}\p{S}]/u;
  function flanking(text: string, at: number, structure: MarkdownStructure) {
    const marker = text[at];
    let from = at, to = at;
    while (from > 0 && text[from - 1] === marker && !structure.escaped[from - 1]) from--;
    while (to < text.length && text[to] === marker) to++;
    const before = from > 0 ? text[from - 1] : " ", after = to < text.length ? text[to] : " ";
    const spaceBefore = /\s/.test(before), spaceAfter = /\s/.test(after);
    const markBefore = PUNCTUATION.test(before), markAfter = PUNCTUATION.test(after);
    return {
      left: !spaceAfter && (!markAfter || spaceBefore || markBefore),
      right: !spaceBefore && (!markBefore || spaceAfter || markAfter),
    };
  }

  function closingDelimiter(text: string, delimiter: string, from: number, structure: MarkdownStructure,
                            emphasis?: boolean) {
    let at = text.indexOf(delimiter, from);
    while (at >= 0) {
      if (!structure.escaped[at] && text.slice(from, at).trim() &&
          (!emphasis || flanking(text, at, structure).right)) return at;
      at = text.indexOf(delimiter, at + delimiter.length);
    }
    return -1;
  }

  function bracketTarget(text: string, start: number, image: boolean, structure: MarkdownStructure) {
    const labelStart = start + (image ? 2 : 1);
    const close = structure.nextBracket[labelStart];
    if (close < 0 || text[close + 1] !== "(" || structure.escaped[close + 1]) return null;
    const end = structure.parenClose[close + 1];
    if (end < 0) return null;
    return {
      label: text.slice(labelStart, close),
      target: text.slice(close + 2, end),
      end: end + 1,
      raw: text.slice(start, end + 1),
    };
  }

  function trimBareEnd(raw: string) {
    const counts: Record<string, number> = { "(": 0, ")": 0, "[": 0, "]": 0, "{": 0, "}": 0 };
    for (const ch of raw) if (Object.hasOwn(counts, ch)) counts[ch]++;
    let end = raw.length;
    while (end) {
      if (/[.,;:!?"'\u2019\u201d]/.test(raw[end - 1])) {
        end--;
        continue;
      }
      const close = raw[end - 1];
      const open = close === ")" ? "(" : close === "]" ? "[" : close === "}" ? "{" : "";
      // A wrapper contributes an unmatched closer because its opener sits just
      // before the URL token. Counts are updated as closers are removed, which
      // keeps a long run of trailing parentheses linear.
      if (open && counts[close] > counts[open]) {
        counts[close]--;
        end--;
        continue;
      }
      break;
    }
    return { value: raw.slice(0, end), trailing: raw.slice(end) };
  }

  function inlineBoundary(text: string, at: number) {
    return at === 0 || /[\s(\[{<"'\u2018\u201c]/.test(text[at - 1]);
  }

  const AUTOLINK = /<([a-z][a-z0-9+.-]{1,31}:[^\s<>]*)>/iy;

  function bareToken(text: string, start: number) {
    let end = start;
    while (end < text.length && !/[\s<>]/.test(text[end])) end++;
    const raw = text.slice(start, end);
    const trimmed = trimBareEnd(raw);
    return { ...trimmed, end: end - trimmed.trailing.length };
  }

  // How many link labels deep the words being drawn are
  let inLink = 0;
  // The cards a message or a reply names by [[title]]: {title: card id}, as the
  // board found them when the words were written (server.py, cards named in
  // messages). render() holds them for the one call it makes. A title with no
  // entry is the characters it was typed as, and so is every [[ ]] when there
  // are none, which is what an older board sends. A title whose id is "" is one
  // no card has yet, drawn fainter and as no link. A function stands for the refs
  // where they are not known yet (a page's own send, before the board has saved
  // it): it is asked the id of each title the words write out, and answers null for
  // a title that is not to be drawn as one, "" for one no card has yet.
  let cardRefs: CardRefs | CardResolver | null = null;
  // What a title drawn as a link reads: render() is handed, beside the refs, what
  // answers the title the card has now, by its id, so a card renamed since the
  // words were written reads by its new name (card-logic.js, cardTitleNow). The
  // title as typed is drawn when none is handed, and when it answers no title: a
  // card in the Bin or deleted. A waiting title is always drawn as typed.
  let cardTitles: CardTitles | null = null;
  // A card's title written between [[ and ]] on one line. It may hold square brackets that come in
  // pairs, as the title name[bot] does: a [ and the ] after it with no bracket between
  // them, and not followed by ( where it would be a link's words. Anything else with a bracket in it
  // (a lone [ or ], one pair inside another) is no title, and the brackets stay as typed. Every title
  // with no bracket in it reads as it always did. server.py, _CARD_TITLE, reads a title by the same rule.
  const CARD_LINK = /\[\[((?:[^\[\]\n]|\[[^\[\]\n]*\](?!\())+)\]\]/y;
  // a title with no bracket in it, as it was read before titles could hold brackets
  const CARD_PLAIN = /\[\[[^\[\]\n]+\]\]/y;
  // What is written between [[ and ]] as the card's title and the short words to show in its
  // place: the first bar splits them ([[Title|short words]]; a second bar belongs to the words).
  // The title drops one backslash right before the bar (a table's way of writing it) and the
  // spaces and tabs before it; the words drop the spaces and tabs after it and are "" when
  // blank. With no bar the title is all of it and the words are "". An empty title names no card
  // and answers null. server.py, _card_ref_title, reads the title by the same rule.
  function cardLinkParts(inner: string): { title: string; label: string } | null {
    const bar = String(inner).indexOf("|");
    if (bar < 0) return inner ? { title: inner, label: "" } : null;
    let title = inner.slice(0, bar);
    if (title.endsWith("\\")) title = title.slice(0, -1);
    title = title.replace(/[ \t]+$/, "");
    return title ? { title, label: inner.slice(bar + 1).replace(/^[ \t]+/, "") } : null;
  }
  // The word and two colons that make a title a trajectory one: continues::, split from::,
  // merged into:: or asks for::, with any spaces after them, in any case, and not after a letter
  // or a digit (server.py, cards named in messages). When the title behind it is drawn
  // as a card link, or as a waiting one, the word and the colons are not drawn as typed: the
  // title is drawn in one short line in parentheses saying what was done, "(Continued from
  // Title.)", "(Split from Title.)" or "(Merged into Title.)", or in italics with no
  // parentheses for asks for::, "Asks for Title.", the title being the same link or the
  // same faint title as anywhere else. When it is not (no refs, a
  // title no card is named by, code), the characters stay as typed. new:: before a title, which
  // marks a card still to be made, is read and left out: the title stands as any other does.
  const CARD_FORM = /(continues|split[ \t]+from|merged[ \t]+into|asks[ \t]+for|new)::[ \t]*(?=\[\[)/iy;
  // what is drawn before and after the title, by the form's first letter
  const CARD_FORM_SAID: Record<string, [string, string] | undefined> = {
    a: ["<em>Asks for ", ".</em>"], c: ["(Continued from ", ".)"], s: ["(Split from ", ".)"], m: ["(Merged into ", ".)"],
  };
  const WORD_BEFORE = /[\p{L}\p{N}]$/u;

  function plainAlt(label: string) {
    return label.replace(/\\([\\`*_[\]{}()#+\-.!~|])/g, "$1").replace(/[`*_~]/g, "");
  }

  function linkLabel(label: string, depth: number) {
    inLink++;
    try { return renderInline(label, depth); } finally { inLink--; }
  }

  function renderInline(source: unknown, depth?: number) {
    const text = String(source == null ? "" : source);
    if ((depth || 0) > 12) return escapeHTML(text);
    const structure = inlineStructure(text);
    let html = "";
    let i = 0;
    while (i < text.length) {
      if (text[i] === "\\" && i + 1 < text.length && /[\\`*_[\]{}()#+\-.!~|]/.test(text[i + 1])) {
        html += escapeHTML(text[i + 1]);
        i += 2;
        continue;
      }

      if (text[i] === "`") {
        let run = 1;
        while (text[i + run] === "`") run++;
        const delimiter = "`".repeat(run);
        const close = text.indexOf(delimiter, i + run);
        if (close >= 0) {
          html += '<code class="inlinecode">' + escapeHTML(text.slice(i + run, close)) + "</code>";
          i = close + run;
          continue;
        }
      }

      const image = text.startsWith("![", i) ? bracketTarget(text, i, true, structure) : null;
      if (image) {
        const target = safeImageTarget(image.target);
        html += target ? renderAttachment(target, plainAlt(image.label), true) : escapeHTML(image.raw);
        i = image.end;
        continue;
      }

      // a card named by its title: the title drawn as a link to the card the
      // board found for it, with the card's id on it for the page to open. a title
      // written directly after continues::, split from::, merged into:: or asks for:: is the
      // same link, drawn in a short line saying what was done (in parentheses, or in italics
      // for asks for::); after new:: it is
      // the same link, drawn without the word and the colons
      if (cardRefs && (text[i] === "[" && text[i + 1] === "[" || /[aAcCsSmMnN]/.test(text[i]))) {
        let at = i;
        let opening = "";
        let closing = "";
        if (text[i] !== "[") {
          CARD_FORM.lastIndex = i;
          const form = !WORD_BEFORE.test(text.slice(Math.max(0, i - 2), i)) ? CARD_FORM.exec(text) : null;
          if (form) {
            at = i + form[0].length;
            const said = CARD_FORM_SAID[form[1][0].toLowerCase()];
            if (said) [opening, closing] = said;
          }
        }
        if (text[at] === "[" && text[at + 1] === "[") {
          CARD_LINK.lastIndex = at;
          const named = CARD_LINK.exec(text);
          const parts = named ? cardLinkParts(named[1]) : null;
          const card = !parts ? null : typeof cardRefs === "function" ? cardRefs(parts.title) :
            Object.hasOwn(cardRefs, parts.title) ? cardRefs[parts.title] : null;
          // [[[Title]]] has always been the link to Title with a [ and a ] around it: a title that begins
          // with a pair, where the words just after the first [ already name a title, is the card with
          // that whole title only when a card has it, and is no waiting title (server.py, _card_ref_read)
          const held = !!named && named[1][0] === "[" && (CARD_PLAIN.lastIndex = at + 1, CARD_PLAIN.test(text));
          // short words written after the bar are drawn in the title's place, as plain text, and
          // the hover label names the card (data-tip-plain keeps a title ending in (...) whole)
          const tip = (name: string) => parts && parts.label ? ' data-tip="' + escapeAttribute(name) + '" data-tip-plain=""' : "";
          const shown = (name: string) => escapeHTML(parts && parts.label ? parts.label : name);
          if (named && parts && card) {
            const now = cardTitles ? cardTitles(card) : null;
            const name = typeof now === "string" && now ? now : parts.title;
            html += opening + '<span class="cardlink" role="link" data-card="' + escapeAttribute(card) + '"' + tip(name) + ">" +
                    shown(name) + "</span>" + closing;
            i = at + named[0].length;
            continue;
          }
          // a title no card has yet: the title drawn fainter, still a link: a click or tap on it makes the
          // card with exactly this title (data-wait, the page's card-logic.js) and opens it
          if (named && parts && card === "" && !held) {
            // a title over 80 characters, or one that asks for an Omni ticket, can never name a card made by a
            // press (the server's 400), so it stays faint text, not pressable
            const makeable = waitMakeable(parts.title);
            html += opening + '<span class="cardwait"' + (makeable ? ' role="link" data-wait="' + escapeAttribute(parts.title) + '"' : "") + tip(parts.title) + ">" +
                    shown(parts.title) + "</span>" + closing;
            i = at + named[0].length;
            continue;
          }
        }
      }

      const link = text[i] === "[" ? bracketTarget(text, i, false, structure) : null;
      if (link) {
        const target = safeLinkTarget(link.target);
        html += target
          ? '<a href="' + escapeAttribute(target) + '" target="_blank" rel="noopener">' +
            linkLabel(link.label, (depth || 0) + 1) + "</a>"
          : escapeHTML(link.raw);
        i = link.end;
        continue;
      }

      // an address in angle brackets is a link drawn without its brackets
      // (a CommonMark autolink), for an address the card links at all
      if (text[i] === "<" && !structure.escaped[i]) {
        AUTOLINK.lastIndex = i;
        const auto = AUTOLINK.exec(text);
        const target = auto && safeLinkTarget(auto[1]);
        if (auto && target) {
          html += '<a href="' + escapeAttribute(target) + '" target="_blank" rel="noopener">' +
                  escapeHTML(auto[1]) + "</a>";
          i += auto[0].length;
          continue;
        }
      }

      if (inlineBoundary(text, i) && /^https?:\/\//i.test(text.slice(i))) {
        const token = bareToken(text, i);
        const target = safeLinkTarget(token.value);
        if (target) {
          html += '<a href="' + escapeAttribute(target) + '" target="_blank" rel="noopener">' +
                  escapeHTML(token.value) + "</a>";
          i = token.end;
          continue;
        }
      }

      if (inlineBoundary(text, i) && text.startsWith("/uploads/", i)) {
        const token = bareToken(text, i);
        const target = safeImageTarget(token.value);
        if (target) {
          html += renderAttachment(target);
          i = token.end;
          continue;
        }
      }

      // Emphasis and strong together. The closing run has to be read whole:
      // taking its first two markers as the strong close leaves the third
      // standing in the middle of the words, which is what "***alpha***" used
      // to render as. Nothing new is accepted here that was not accepted
      // before; the run is only cut in the right place. A triple with no
      // closing triple falls through to the pair below exactly as it did.
      const opens = (text[i] === "*" || text[i] === "_") && flanking(text, i, structure).left;
      const both = !opens ? null : text.startsWith("***", i) ? "***" : text.startsWith("___", i) ? "___" : null;
      if (both) {
        const close = closingDelimiter(text, both, i + 3, structure, true);
        if (close >= 0) {
          html += "<em><b>" + renderInline(text.slice(i + 3, close), (depth || 0) + 1) + "</b></em>";
          i = close + 3;
          continue;
        }
      }

      const strong = !opens ? null : text.startsWith("**", i) ? "**" : text.startsWith("__", i) ? "__" : null;
      if (strong) {
        const close = closingDelimiter(text, strong, i + 2, structure, true);
        if (close >= 0) {
          html += "<b>" + renderInline(text.slice(i + 2, close), (depth || 0) + 1) + "</b>";
          i = close + 2;
          continue;
        }
      }

      if (text.startsWith("~~", i)) {
        const close = closingDelimiter(text, "~~", i + 2, structure);
        if (close >= 0) {
          html += "<del>" + renderInline(text.slice(i + 2, close), (depth || 0) + 1) + "</del>";
          i = close + 2;
          continue;
        }
      }

      if (opens) {
        const marker = text[i];
        const wordUnderscore = marker === "_" && i > 0 && /[\p{L}\p{N}]/u.test(text[i - 1]);
        const close = wordUnderscore ? -1 : closingDelimiter(text, marker, i + 1, structure, true);
        if (close >= 0 && !(marker === "_" && /[\p{L}\p{N}]/u.test(text[close + 1] || ""))) {
          html += "<em>" + renderInline(text.slice(i + 1, close), (depth || 0) + 1) + "</em>";
          i = close + 1;
          continue;
        }
      }

      html += escapeHTML(text[i]);
      i++;
    }
    return html;
  }

  // A backtick fence's label cannot hold a backtick (CommonMark), so a line
  // like "```code``` x" is a code span in a paragraph and not a fence
  function fenceStart(line: string) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    return fence && fence[1][0] === "`" && fence[2].includes("`") ? null : fence;
  }

  function headingStart(line: string) {
    const match = /^ {0,3}(#{1,6})(.*)$/.exec(line);
    if (!match || (match[2] && !/^[\t ]/.test(match[2]))) return null;
    let text = match[2].replace(/^[\t ]+/, "");
    // Closing hashes count as syntax only when whitespace separates them from
    // content. Thus "# C#" keeps the language name while "# C #" closes it.
    text = /^#+[\t ]*$/.test(text) ? "" :
      text.replace(/[\t ]+#+[\t ]*$/, "").replace(/[\t ]+$/, "");
    return { level: match[1].length, text };
  }

  function horizontalRule(line: string) {
    const compact = line.trim().replace(/\s/g, "");
    return compact.length >= 3 && (/^-+$/.test(compact) || /^\*+$/.test(compact) || /^_+$/.test(compact));
  }

  function indentWidth(value: string) {
    let width = 0;
    for (const ch of value) width += ch === "\t" ? 4 - (width % 4) : 1;
    return width;
  }

  function leadingWidth(line: string) {
    return indentWidth((/^[\t ]*/.exec(line) || [""])[0]);
  }

  function removeIndent(line: string, wanted: number) {
    let width = 0;
    let at = 0;
    while (at < line.length && width < wanted && (line[at] === " " || line[at] === "\t")) {
      width += line[at] === "\t" ? 4 - (width % 4) : 1;
      at++;
    }
    return line.slice(at);
  }

  function listStart(line: string) {
    const match = /^([\t ]*)([-+*]|\d+[.)])([\t ]+)(.*)$/.exec(line);
    if (!match) return null;
    const indent = indentWidth(match[1]);
    return {
      indent,
      ordered: /^\d/.test(match[2]),
      start: /^\d/.test(match[2]) ? parseInt(match[2], 10) : 1,
      content: match[4],
      contentIndent: indent + match[2].length + indentWidth(match[3]),
    };
  }

  // whether a backslash right before i escapes it: an odd run of them
  function escapedAt(line: string, i: number) {
    let run = 0;
    while (line[i - 1 - run] === "\\") run++;
    return run % 2 === 1;
  }

  // the whole [[...]] written at i, or null (the same reading a title is drawn by)
  function cardLinkAt(line: string, i: number) {
    CARD_LINK.lastIndex = i;
    const found = CARD_LINK.exec(line);
    return found ? found[0] : null;
  }

  function splitTableRow(line: string) {
    const cells = [];
    let cell = "";
    let codeRun = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === "`") {
        let run = 1;
        while (line[i + run] === "`") run++;
        if (!codeRun) codeRun = run;
        else if (codeRun === run) codeRun = 0;
        cell += "`".repeat(run);
        i += run - 1;
      } else if (!codeRun && line[i] === "[" && line[i + 1] === "[" && !escapedAt(line, i) && cardLinkAt(line, i)) {
        // a card link keeps its own bar: [[Title|words]] is one cell's words, with no backslash
        const found = cardLinkAt(line, i)!;
        cell += found;
        i += found.length - 1;
      } else if (!codeRun && line[i] === "\\" && line[i + 1] === "|") {
        cell += "\\|";
        i++;
      } else if (!codeRun && line[i] === "|") {
        cells.push(cell.trim());
        cell = "";
      } else {
        cell += line[i];
      }
    }
    cells.push(cell.trim());
    if (!cells[0]) cells.shift();
    if (cells.length && !cells[cells.length - 1]) cells.pop();
    return cells;
  }

  function tableAt(lines: string[], at: number) {
    if (at + 1 >= lines.length || !lines[at].includes("|") || !lines[at + 1].includes("-")) return null;
    const head = splitTableRow(lines[at]);
    const rule = splitTableRow(lines[at + 1]);
    if (!head.length || head.length !== rule.length || !rule.every(cell => /^:?-{3,}:?$/.test(cell))) return null;
    return { head, rule };
  }

  function blockStart(lines: string[], at: number) {
    const line = lines[at] || "";
    return !!(fenceStart(line) || headingStart(line) || horizontalRule(line) ||
      /^ {0,3}> ?/.test(line) || listStart(line) || /^( {4}|\t)/.test(line) || tableAt(lines, at));
  }

  function codeBlock(code: string, language: string) {
    const label = String(language || "").trim();
    const languageHTML = label ? '<span class="codelang">' + escapeHTML(label) + "</span>" : "";
    const languageData = label ? ' data-language="' + escapeAttribute(label) + '"' : "";
    const oneLine = /\n/.test(String(code).replace(/\n$/, "")) ? "" : ' data-lines="1"';
    return '<div class="codeblockwrap"' + languageData + oneLine + '><button type="button" class="copybtn" aria-label="copy code" data-tip="Copy Code">' +
      COPY_ICON + '</button>' + languageHTML + '<pre class="codeblock"><code>' + escapeHTML(code) + "</code></pre></div>";
  }

  // The older way to copy, for a page the clipboard API will not serve (a plain
  // connection has no navigator.clipboard, and a refusal rejects): the block's
  // text is selected where it stands and copied, then the selection is dropped.
  function copySelected(code: Element) {
    const selection = globalThis.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(code);
    selection.removeAllRanges();
    selection.addRange(range);
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (error) { copied = false; }
    selection.removeAllRanges();
    return copied;
  }

  // A press on a block's copy button puts the block's text on the clipboard and
  // shows a tick for a moment where the icon was.
  function copyCodeBlock(button: Element) {
    const code = button.parentElement!.querySelector("code");
    const shown = () => {
      button.innerHTML = COPIED_ICON;
      setTimeout(() => { button.innerHTML = COPY_ICON; }, 1200);
    };
    const selected = () => { if (code && copySelected(code)) shown(); };
    if (!navigator.clipboard || !navigator.clipboard.writeText) { selected(); return Promise.resolve(); }
    return navigator.clipboard.writeText(code ? code.textContent : "").then(shown, selected);
  }

  // ---- saving a picture ----------------------------------------------------
  // The name a picture is saved under: its own file name from its address, less
  // the number the board put in front of it when it was uploaded, or the name
  // its button was given (a box's picture has no file name of its own, so its
  // button carries the box's title). A name with no picture extension gets the
  // one its type has, and a name that comes to nothing is "picture".
  function pictureName(src: string, given: string | undefined, type: string) {
    let name = given || "";
    if (!name) {
      const last = src.split(/[?#]/)[0].split("/").pop() || "";
      try { name = decodeURIComponent(last); } catch (_) { name = last; }
      name = name.replace(/^\d{13,19}-/, "");
    }
    name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
    if (!name) name = "picture";
    if (attachmentInfo(name)?.kind !== "image") {
      const ext = Object.keys(ATTACHMENT_TYPES).find(e => ATTACHMENT_TYPES[e][0] === "image" && ATTACHMENT_TYPES[e][1] === type);
      name += "." + (ext || "png");
    }
    return name;
  }

  // The picture a button saves is the one right before it. Its bytes are fetched
  // once, from the board's own address, and kept for the last few pictures, so
  // that a press (or the touch that comes just before it) finds them ready: the
  // share sheet of a phone's installed app opens only inside the press.
  const pictureEntries = new Map<string, PictureEntry>();
  function pictureEntry(button: Element) {
    const img = button.previousElementSibling as HTMLImageElement | null;
    if (!img || img.tagName !== "IMG") return null;
    const src = img.currentSrc || img.src;
    let entry = pictureEntries.get(src);
    if (!entry) {
      const made = { file: null, src } as unknown as PictureEntry;
      made.done = fetch(src).then(response => {
        if (!response.ok) throw new Error("the picture did not come: " + response.status);
        return response.blob();
      }).then(blob => {
        const name = pictureName(src, (button as HTMLElement).dataset.name, blob.type);
        const type = blob.type || attachmentInfo(name)?.type || "image/png";
        return (made.file = new File([blob], name, { type }));
      });
      made.done.catch(() => { if (pictureEntries.get(src) === made) pictureEntries.delete(src); });
      pictureEntries.set(src, made);
      while (pictureEntries.size > 3) pictureEntries.delete(pictureEntries.keys().next().value!);
      entry = made;
    }
    return entry;
  }
  function warmPicture(button: Element) { pictureEntry(button); }

  // A file saved as a download: a link of its own with the file's name, clicked
  // past the board's link guard (clickDownload, card-logic.js) where there is one.
  function saveFile(file: File | null, href: string, name: string) {
    const url = file ? URL.createObjectURL(file) : href;
    const link = document.createElement("a");
    link.href = url; link.download = name; link.style.display = "none";
    const guarded = (globalThis as { clickDownload?: (anchor: HTMLAnchorElement) => void }).clickDownload;
    if (guarded) guarded(link);
    else { document.body.appendChild(link); link.click(); link.remove(); }
    if (file) setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  // A press on a picture's download button saves the picture under its own
  // file name and shows a tick for a moment where the icon was. On the Mac, and
  // in a phone's browser, that is a download. A phone's installed app cannot
  // download (WebKit bug 290847: a download link there leaves the app on a
  // page it cannot leave), so it opens the share sheet with the file, whose
  // Save Image and Save to Files keep it.
  function downloadPicture(button: Element): Promise<void> {
    const entry = pictureEntry(button);
    if (!entry) return Promise.resolve();
    const shown = () => {
      button.innerHTML = COPIED_ICON;
      setTimeout(() => { button.innerHTML = DOWNLOAD_ICON; }, 1200);
    };
    const nav = navigator as Navigator & { standalone?: boolean };
    const installed = nav.standalone === true;
    const keep = (file: File) => {
      if (installed && typeof nav.canShare === "function" && nav.canShare({ files: [file] }))
        return nav.share({ files: [file] }).then(shown, (error: { name?: string }) => {
          if (error && error.name !== "AbortError") throw error;
        });
      saveFile(file, "", file.name);
      shown();
      return Promise.resolve();
    };
    // the picture could not be fetched: the browser is asked for it by its address
    const direct = () => {
      if (installed) return;
      saveFile(null, entry.src, pictureName(entry.src, (button as HTMLElement).dataset.name, ""));
      shown();
    };
    // ready already: shared inside the press itself
    if (entry.file) return keep(entry.file).catch(() => {});
    return entry.done.then(keep, direct).catch(() => {});
  }

  function imageGrid(lines: string[]) {
    const rendered = lines.map(line => renderInline(line, 0));
    const image = /<span class="shotwrap"><img class="shot"[^>]*><button[^>]*>.*?<\/button><\/span>|<img class="shot"[^>]*>/g;
    let total = 0;
    for (const line of rendered) {
      const matches = line.match(image) || [];
      total += matches.length;
      if (line.replace(image, "").trim()) return "";
    }
    if (total < 2) return "";
    return rendered.map(line => {
      const matches = line.match(image) || [];
      if (matches.length < 2) return matches[0] || "";
      return '<span class="shotgrid" data-n="' + Math.min(matches.length, 4) + '">' + matches.join("") + "</span>";
    }).join("");
  }

  // An item of one paragraph is drawn without the paragraph. So are an item's
  // words with a list right under them when no blank line stands in the item
  // (a tight item, as CommonMark draws one): a paragraph's margin would open a
  // gap between the words and the list nested under them.
  function compactListItem(html: string, tight: boolean) {
    if (html.startsWith("<p>") && html.endsWith("</p>") && html.indexOf("</p>") === html.length - 4) {
      return html.slice(3, -4);
    }
    const end = html.indexOf("</p>");
    if (tight && html.startsWith("<p>") && /^<[ou]l[ >]/.test(html.slice(end + 4))) {
      return html.slice(3, end) + html.slice(end + 4);
    }
    return html;
  }

  function renderList(lines: string[], start: number, depth: number) {
    const first = listStart(lines[start])!;
    const tag = first.ordered ? "ol" : "ul";
    let attrs = first.ordered && first.start !== 1 ? ' start="' + first.start + '"' : "";
    const items = [];
    let at = start;
    while (at < lines.length) {
      const marker = listStart(lines[at]);
      if (!marker || marker.indent !== first.indent || marker.ordered !== first.ordered) break;
      const item = [marker.content];
      at++;
      while (at < lines.length) {
        const line = lines[at];
        if (!line.trim()) {
          item.push("");
          at++;
          continue;
        }
        const next = listStart(line);
        const indent = leadingWidth(line);
        if (next && next.indent === first.indent) break;
        if (next && next.indent < first.indent) break;
        if (indent < first.indent) break;
        if (indent === first.indent && blockStart(lines, at)) break;
        // a line that is no item's and is not indented under one is a paragraph
        // of its own, as a line after a quote is, and not more of the last item
        // (CommonMark would carry it on)
        if (indent <= first.indent && !next) break;
        item.push(removeIndent(line, marker.contentIndent));
        at++;
      }
      while (item.length && !item[item.length - 1].trim()) item.pop();
      const tight = item.every(line => line.trim());
      items.push("<li>" + compactListItem(renderBlocks(item, depth + 1), tight) + "</li>");
    }
    if (first.ordered) {
      const digits = String(Math.max(first.start, first.start + items.length - 1)).length;
      if (digits > 1) attrs += ' class="md-ol' + Math.min(digits, 4) + '"';
    }
    return { html: "<" + tag + attrs + ">" + items.join("") + "</" + tag + ">", at };
  }

  function renderTable(lines: string[], start: number, table: { head: string[]; rule: string[] }) {
    const alignments = table.rule.map(cell => cell.startsWith(":") && cell.endsWith(":") ? "center" :
      cell.endsWith(":") ? "right" : cell.startsWith(":") ? "left" : "");
    const cell = (tag: string, value: string, index: number) => "<" + tag + (alignments[index] ? ' class="md-align-' + alignments[index] + '"' : "") +
      ">" + renderInline(value, 0) + "</" + tag + ">";
    let html = '<div class="tablewrap"><table><thead><tr>' +
      table.head.map((value, index) => cell("th", value, index)).join("") + "</tr></thead><tbody>";
    let at = start + 2;
    while (at < lines.length && lines[at].trim() && lines[at].includes("|")) {
      // Render exactly the cells supplied by the row. Missing trailing cells
      // need no elements, while cells beyond the header still contain authored
      // data and must remain visible. Mapping every header for a sparse row
      // would amplify H columns by R rows into H*R blank output.
      const values = splitTableRow(lines[at]);
      html += "<tr>" + values.map((value, index) => cell("td", value, index)).join("") + "</tr>";
      at++;
    }
    return { html: html + "</tbody></table></div>", at };
  }

  function renderBlocks(sourceLines: string[] | string, depth: number) {
    const lines = Array.isArray(sourceLines) ? sourceLines : String(sourceLines || "").split("\n");
    const blockDepth = depth || 0;
    if (blockDepth >= MAX_BLOCK_DEPTH) {
      return lines.length ? "<p>" + lines.map(line => renderInline(line, 0)).join("<br>") + "</p>" : "";
    }
    let html = "";
    let at = 0;
    while (at < lines.length) {
      if (!lines[at].trim()) {
        at++;
        continue;
      }

      const fence = fenceStart(lines[at]);
      if (fence) {
        const marker = fence[1];
        const language = fence[2].trim();
        const close = new RegExp("^ {0,3}" + marker[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "{" + marker.length + ",}\\s*$");
        const code = [];
        at++;
        while (at < lines.length && !close.test(lines[at])) code.push(lines[at++]);
        if (at < lines.length) at++;
        html += codeBlock(code.join("\n"), language);
        continue;
      }

      const heading = headingStart(lines[at]);
      if (heading) {
        html += "<h" + heading.level + ">" + renderInline(heading.text, 0) + "</h" + heading.level + ">";
        at++;
        continue;
      }

      if (horizontalRule(lines[at])) {
        html += "<hr>";
        at++;
        continue;
      }

      const table = tableAt(lines, at);
      if (table) {
        const rendered = renderTable(lines, at, table);
        html += rendered.html;
        at = rendered.at;
        continue;
      }

      if (/^ {0,3}> ?/.test(lines[at])) {
        const quote = [];
        while (at < lines.length && /^ {0,3}> ?/.test(lines[at])) {
          quote.push(lines[at].replace(/^ {0,3}> ?/, ""));
          at++;
        }
        html += "<blockquote>" + renderBlocks(quote, blockDepth + 1) + "</blockquote>";
        continue;
      }

      if (listStart(lines[at])) {
        const rendered = renderList(lines, at, blockDepth);
        html += rendered.html;
        at = rendered.at;
        continue;
      }

      if (/^( {4}|\t)/.test(lines[at])) {
        const code = [];
        while (at < lines.length && (!lines[at].trim() || /^( {4}|\t)/.test(lines[at]))) {
          code.push(lines[at].trim() ? removeIndent(lines[at], 4) : "");
          at++;
        }
        while (code.length && !code[code.length - 1]) code.pop();
        html += codeBlock(code.join("\n"), "");
        continue;
      }

      const paragraph = [lines[at++]];
      while (at < lines.length && lines[at].trim() && !blockStart(lines, at)) paragraph.push(lines[at++]);
      html += imageGrid(paragraph) || "<p>" + paragraph.map(line => renderInline(line, 0)).join("<br>") + "</p>";
    }
    return html;
  }

  function render(source: unknown, refs?: CardRefs | CardResolver | null, titles?: CardTitles | null) {
    const held = cardRefs, heldTitles = cardTitles;
    cardRefs = refs && (typeof refs === "object" || typeof refs === "function") ? refs : null;
    cardTitles = typeof titles === "function" ? titles : null;
    try {
      return renderBlocks(String(source == null ? "" : source).replace(/\r\n?/g, "\n").split("\n"), 0);
    } finally {
      cardRefs = held;
      cardTitles = heldTitles;
    }
  }

  return { render, renderInline, cardLinkParts, cardLinkAt, escapeHTML, escapeAttribute, safeLinkTarget, safeImageTarget, copyCodeBlock,
    downloadPicture, warmPicture, downloadButton, pictureName, renderAttachment, attachmentInfo, attachmentFile, ATTACHMENT_TYPES, ATTACHMENT_ACCEPT, MAX_ATTACHMENT_SIZE };
});
