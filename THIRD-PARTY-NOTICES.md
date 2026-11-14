# Third-Party Notices

`app/cm-markdown.js` is a prebuilt bundle of the CodeMirror 6 editor, built in
this repository by `tools/typescript/cm-markdown.mts` from the packages listed
below, at the exact versions `tools/typescript/package.json` pins. Each is
distributed under the MIT License, whose text and copyright notices follow.

## Bundled packages

| Package | Version | Licence |
| --- | --- | --- |
| @codemirror/state | 6.7.1 | MIT |
| @codemirror/view | 6.43.9 | MIT |
| @codemirror/commands | 6.11.0 | MIT |
| @codemirror/language | 6.12.4 | MIT |
| @codemirror/lang-markdown | 6.5.2 | MIT |
| @codemirror/lang-css | 6.3.1 | MIT |
| @codemirror/lang-html | 6.4.12 | MIT |
| @codemirror/lang-javascript | 6.2.5 | MIT |
| @codemirror/search | 6.7.1 | MIT |
| @codemirror/autocomplete | 6.20.3 | MIT |
| @lezer/common | 1.5.2 | MIT |
| @lezer/css | 1.3.6 | MIT |
| @lezer/highlight | 1.2.3 | MIT |
| @lezer/html | 1.3.13 | MIT |
| @lezer/javascript | 1.5.4 | MIT |
| @lezer/lr | 1.4.10 | MIT |
| @lezer/markdown | 1.7.2 | MIT |
| @marijn/find-cluster-break | 1.0.4 | MIT |
| crelt | 1.0.7 | MIT |
| style-mod | 4.1.3 | MIT |
| w3c-keyname | 2.2.8 | MIT |
| codemirror-live-markdown | 0.5.1-alpha.1 | MIT |

## Copyright notices

- CodeMirror (`@codemirror/*`) and the packages it is built on (`@lezer/*`,
  `crelt`, `style-mod`, `w3c-keyname`, `@marijn/find-cluster-break`):
  Copyright (C) 2018 by Marijn Haverbeke and others.
- `codemirror-live-markdown`: Copyright (C) the codemirror-live-markdown
  authors.

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## d3-force

`app/graph-force.js` holds the published UMD builds of four d3 packages,
unchanged, which the graph of the links between cards (`app/graph.js`) lays
its cards out with. Nothing is fetched at runtime. The builds were taken from
each package's `dist/` folder as published on npm.

| Package | Version |
| --- | --- |
| d3-dispatch | 3.0.1 |
| d3-quadtree | 3.0.1 |
| d3-timer | 3.0.1 |
| d3-force | 3.0.0 |

Source: `https://github.com/d3/d3-force` and the other three under
`https://github.com/d3`. All four are distributed under the ISC License,
with the same text:

### ISC License (d3)

Copyright 2010-2021 Mike Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.

## Lucide icons

The navigator's file-type icons are Lucide, the chosen set for now; they are easy
to swap later. Update or remove this notice if the icons change.

`app/index.html` embeds five file-type icons from Lucide as inline static SVG path
data (the `FILENAV_ICONS` constant): `folder`, `file-text`, `file-code`, `image` and
`file`. No package is installed and nothing is fetched at runtime; only the exact
path geometry is copied in. The icons were taken from Lucide release `1.47.0`,
commit `3b9ea6d08707edc439f25a4c354cb0d6b8bee973`, at
`https://github.com/lucide-icons/lucide`. None of the five belong to Lucide's
Feather-derived subset, so all are covered by the ISC License below.

The Mac board's top bar also draws Lucide's `bug` (the feedback button, the
`#feedbackbtn` button in `app/index.html`) as inline static SVG path data, its
geometry unchanged, at 15px with a 2 stroke like the bar's other icons. It was
copied from the `icons/bug.svg` on Lucide's main branch on 2026-10-15, and it is
not part of Feather's set either, so it is covered by the same ISC License.

The token chart's download button draws Lucide's `download`, `loader-circle` and
`check` the same way (inline static SVG path data, geometry unchanged, 14px with a
2 stroke), covered by the same ISC License.

The bar's links button, which opened the links between cards and is taken off the
bar for now, drew Lucide's `waypoints` the same way, at 15px with a 2 stroke
like the bar's other icons. It was copied from `icons/waypoints.svg` on Lucide's
main branch on 2026-10-18; it is not part of Feather's set either, so it is
covered by the same ISC License.

The board restarting screen, on the Mac board and the phone, draws Lucide's
`rotate-cw` the same way (inline static SVG path data, geometry unchanged, a 2
stroke at the words' size, the `COVER_ICONS` constant in `app/card-logic.js`). It
was copied from `icons/rotate-cw.svg` at commit
`55782beff3a0133df79c417eb68f96e8f19e2404` of `https://github.com/lucide-icons/lucide`
on 2026-11-13; it is not part of Feather's set either, so it is covered by the
same ISC License.

### ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## Feather icons

The attach button's paperclip is Feather's `paperclip`. `app/index.html`,
`app/m.html`, `app/onboarding.html` and `app/m-gate.html` embed its path as
inline static SVG path data (the `CLIP_ICON` constant, and the gate page's
sample typing box); the geometry is unchanged, drawn at 17px with a 1.9 stroke.
No package is installed and nothing is fetched at runtime. Source:
`https://github.com/feathericons/feather`.

The links sheet's fit button (`app/graph.js`, the `FIT` constant) draws
Feather's `maximize` the same way, with the path data Lucide publishes for it
(`icons/maximize.svg` on Lucide's main branch, 2026-10-18), geometry unchanged,
at 14px with a 2 stroke.

Feather is distributed under the MIT License, whose text is given above, with
this copyright notice: Copyright (c) 2013-2017 Cole Bemis.

## Phosphor icons

The microphone that takes the paperclip's place while a reply box listens, and
the small microphone before a message sent with dictated words, are Phosphor's
`microphone` in its fill weight. `app/index.html` and `app/m.html` embed its
path as inline static SVG path data (the record button's `--micshape`), and
`app/card-tokens.css` embeds it the same way for the message's mark; the
geometry is unchanged. No package is installed and nothing is fetched at
runtime. It was copied from `assets/fill/microphone-fill.svg` on the main branch
of `https://github.com/phosphor-icons/core` on 2026-11-14.

Phosphor is distributed under the MIT License, whose text is given above, with
this copyright notice: Copyright (c) 2023 Phosphor Icons.

## Inter

The chart picture the home page saves (`app/home-widgets.js`) carries the latin
subset of Inter, the variable font (weights 100 to 900), as the `INTER_LATIN`
constant, a base64 WOFF2 file taken unchanged from Google Fonts (version 20,
`https://fonts.google.com/specimen/Inter`), so the name and the repo link on the
picture are drawn in Inter without the network. Inter is Copyright (c) 2016 The
Inter Project Authors (`https://github.com/rsms/inter`) and is licensed under the
SIL Open Font License, Version 1.1, `https://openfontlicense.org`.

## Web fonts

The pages are set in Newsreader, IBM Plex Sans, IBM Plex Mono and Inter, served
from `app/fonts/` so no page asks another site for a typeface; the terminal
panel carries its own copies of the IBM Plex files in
`desktop/shared/terminal/fonts/`. The files are the WOFF2 files Google Fonts
sends for these families, unchanged, and `app/fonts/README` gives each file's
address and SHA-256. All four families are licensed under the SIL Open Font
License, Version 1.1, `https://openfontlicense.org`, whose text is in
`app/fonts/OFL-Inter.txt`, `app/fonts/OFL-Newsreader.txt` and
`app/fonts/OFL-IBM-Plex.txt`, with these copyright notices:

- Inter: Copyright 2020 The Inter Project Authors (`https://github.com/rsms/inter`).
- Newsreader: Copyright 2020 The Newsreader Project Authors
  (`http://github.com/productiontype/Newsreader`).
- IBM Plex Sans and IBM Plex Mono: Copyright 2017 IBM Corp. with Reserved Font
  Name "Plex".

## List of Dirty, Naughty, Obscene, and Otherwise Bad Words

The swear words and slurs in `app/expletives.txt`, the word list behind the
"Replace curse words" setting, are taken from the English list (`en`, as of
its 2020-07-13 commit) of "List of Dirty, Naughty, Obscene, and Otherwise Bad
Words" by Shutterstock and its contributors,
`https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words`.
It is licensed under the Creative Commons Attribution 4.0 International
licence, `https://creativecommons.org/licenses/by/4.0/`. The list was changed:
only its swear words and slurs are kept, multi-word entries are cut to the root
they hold, the words are sorted under the file's three headings, and other
words were added. The file's header says the same.
