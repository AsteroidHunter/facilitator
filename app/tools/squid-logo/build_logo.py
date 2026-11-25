#!/usr/bin/env python3
"""Cut every raster copy of the squid logo from the source, with crisp edges.

Run from the top of the repo (standard library only, about a minute):

    python3 app/tools/squid-logo/build_logo.py

The source (app/assets/squid-logo-grid.txt) is the squid drawn on a clean grid of
blocks, one character per block: "." background, "o" orange, "#" black, "s" the
eye shine. Each block is drawn CELL pixels square with MARGIN blocks of clear
margin, and each output pixel is decided from the grid pixels whose centres fall
inside it, and is never a blend:

- ink if at least half of those pixels are ink, else background (transparent for
  the lockups and splash, the icon background for the icons);
- an ink pixel takes the colour most of those pixels have: orange, black or shine.

So every output has the background and at most three flat colours, and no edge
pixel is a blend of two of them.

Each file keeps the place and size it had: the squid centred, the lockups and
splash in a square window sized so the squid is 0.893 of the picture's height,
the icons at their old width on the background (252, 251, 249) (the phone app's
own icons at 0.9 of it), and the phone button cut to the squid's own bounds.

The Mac app's icon (m-icon-mac-1024.png) is drawn differently: on a transparent
1024 canvas, as a rounded tile with a drop shadow, the way macOS draws every app
icon (see MAC_ICON below), with the squid in the tile at the phone icon's share.
"""

from __future__ import annotations

import argparse
import base64
import bisect
import math
import re
import struct
import sys
import zlib
from pathlib import Path

APP = Path(__file__).resolve().parents[2]
SOURCE = APP / "assets" / "squid-logo-grid.txt"
SETUP_MARK = APP.parent / "desktop" / "electron" / "src" / "setup" / "mark.png"
CELL = 30                           # grid pixels per block
MARGIN = 2                          # blocks of clear margin round the squid
CODES = {".": 0, "o": 1, "#": 2, "s": 3}

ORANGE = (255, 156, 46)
BLACK = (0, 0, 0)
SHINE = (255, 247, 176)
PALETTE = (ORANGE, BLACK, SHINE)
BACKGROUND = (252, 251, 249)        # the icons' own background

# The squid's bounds and solid extent in the grid's pixels (x, y, width, height):
# ink reaches all four edges of the grid, so both are its extent without the margin.
# main() checks them against the grid it reads.
BOUNDS = (60, 60, 2130, 2070)
SOLID = BOUNDS
WINDOW_SHARE = 0.893                # squid height over picture height in the lockups and splash

# The Mac app's manifest and the favicon link share m-icon-192.png and
# m-icon-512.png, so those stay at full size. The phone app's own icons (the
# apple-touch-icon and the phone manifest's pair) draw the squid smaller, by
# PHONE_ICON_SCALE or the --phone-scale option.
PHONE_ICON_SCALE = 0.9
ICON_SIDES = {"m-icon-180.png": 180, "m-icon-192.png": 192, "m-icon-512.png": 512,
              "m-icon-phone-192.png": 192, "m-icon-phone-512.png": 512}
PHONE_ONLY = ("m-icon-180.png", "m-icon-phone-192.png", "m-icon-phone-512.png")
ICON_SQUID_WIDTH = {180: 156, 192: 166, 512: 442}   # the drawn squid's width at full size

# The Mac app's icon. macOS shows an icon file as it is and rounds nothing, so every
# Mac app icon is drawn on Apple's grid: a 1024 x 1024 transparent canvas, a rounded
# tile smaller than it, 824 x 824 and centred, which leaves 100 pixels of transparent
# margin on each side, and the system's soft drop shadow under the tile. A full-bleed
# square, as the phone's icons are (iOS rounds those), reads as too large beside
# the other icons in the Dock and Finder.
# Sources: Apple's Human Interface Guidelines, App icons ("you need to create your
# macOS app icon in the correct shape"; "the app icon template includes the
# system-defined drop shadow"); an Apple developer-support engineer on
# developer.apple.com/forums/thread/756216 (the template icon "has a transparent border
# of approximately 100 pixels"); and the figures Apple's template draws, as measured
# in developer.apple.com/forums/thread/670578: tile 824, corner radius 185.4 in a
# continuous (smooth, not circular) corner, shadow 28 blur, 12 down, black at 50%.
# The squid sits in the tile at the share of the width it has in the phone's icon.
MAC_ICON = "m-icon-mac-1024.png"
MAC_CANVAS = 1024
MAC_TILE = 824
MAC_RADIUS = 185.4
MAC_SMOOTHING = 0.6                 # the continuous corner's smoothing, the share that matches Apple's
MAC_SHADOW_BLUR = 28                # blur in the usual design-tool sense: a Gaussian of half this deviation
MAC_SHADOW_DOWN = 12
MAC_SHADOW_OPACITY = 0.5


def read_png(path):
    raw = Path(path).read_bytes()
    pos, idat, head = 8, [], None
    while pos < len(raw):
        n = struct.unpack(">I", raw[pos:pos + 4])[0]
        kind, body = raw[pos + 4:pos + 8], raw[pos + 8:pos + 8 + n]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat.append(body)
        pos += n + 12
    w, h, depth, ctype, _, _, interlace = head
    if (depth, ctype, interlace) != (8, 6, 0):
        raise SystemExit("the source must be 8-bit RGBA with no interlace")
    data, stride = zlib.decompress(b"".join(idat)), w * 4
    out, prev, p = bytearray(h * stride), bytearray(stride), 0
    for y in range(h):
        f, line = data[p], bytearray(data[p + 1:p + 1 + stride])
        p += 1 + stride
        if f == 1:
            for i in range(4, stride):
                line[i] = (line[i] + line[i - 4]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                a = line[i - 4] if i >= 4 else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - 4] if i >= 4 else 0
                b = prev[i]
                c = prev[i - 4] if i >= 4 else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out[y * stride:(y + 1) * stride] = line
        prev = line
    return w, h, out


def write_png(w, h, pixels, channels):
    """8-bit PNG, `channels` 3 (RGB) or 4 (RGBA), no filter, no palette."""
    stride = w * channels
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw += pixels[y * stride:(y + 1) * stride]

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    ctype = 6 if channels == 4 else 2
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def grid_kinds(rows, cell=CELL, margin=MARGIN):
    """One byte per pixel of the grid drawn `cell` pixels to a block with `margin`
    blocks of clear margin: 0 background, 1 orange, 2 black, 3 shine. Returns
    (width, height, kinds). Refuses ragged rows, no rows and unknown characters."""
    if not rows:
        raise SystemExit("the squid grid has no rows")
    if len({len(r) for r in rows}) != 1:
        raise SystemExit("the squid grid's rows are not all the same length")
    bad = sorted({c for r in rows for c in r} - set(CODES))
    if bad:
        raise SystemExit(f"the squid grid holds characters other than . o # s: {bad}")
    cols = len(rows[0]) + 2 * margin
    w, h = cols * cell, (len(rows) + 2 * margin) * cell
    kinds = bytearray(w * h)
    for j, row in enumerate(rows):
        line = bytearray(w)
        for i, ch in enumerate(row):
            code = CODES[ch]
            if code:
                x = (margin + i) * cell
                line[x:x + cell] = bytes([code]) * cell
        for y in range((margin + j) * cell, (margin + j + 1) * cell):
            kinds[y * w:(y + 1) * w] = line
    return w, h, kinds


def solid_extent(w, h, kinds):
    xs0, ys0, xs1, ys1 = w, h, -1, -1
    for y in range(h):
        row = kinds[y * w:(y + 1) * w]
        if any(row):
            xs0, xs1 = min(xs0, next(x for x in range(w) if row[x])), max(xs1, w - 1 - next(x for x in range(w) if row[w - 1 - x]))
            ys0, ys1 = min(ys0, y), max(ys1, y)
    return xs0, ys0, xs1 - xs0 + 1, ys1 - ys0 + 1


def render(w, h, kinds, out_w, out_h, scale_x, scale_y, origin_x, origin_y):
    """Out pixel (u, v) takes the source pixels whose centres land in it:
    source x -> (x + 0.5 - origin_x) * scale_x. Returns one class per out pixel."""
    cols = [-1] * w
    for x in range(w):
        u = int((x + 0.5 - origin_x) * scale_x // 1)
        if 0 <= u < out_w:
            cols[x] = u
    # counts[v][u] = [total pixels, background, orange, black, shine]
    counts = [[[0, 0, 0, 0, 0] for _ in range(out_w)] for _ in range(out_h)]
    for y in range(h):
        v = int((y + 0.5 - origin_y) * scale_y // 1)
        if not 0 <= v < out_h:
            continue
        row, line = kinds[y * w:(y + 1) * w], counts[v]
        for x in range(w):
            u = cols[x]
            if u >= 0:
                cell = line[u]
                cell[0] += 1
                cell[1 + row[x]] += 1
    result = bytearray(out_w * out_h)
    for v in range(out_h):
        for u in range(out_w):
            total, bg, o, k, s = counts[v][u]
            if total == 0 or bg * 2 > total:      # fewer than half the pixels are ink
                continue
            ink = (o, k, s)
            result[v * out_w + u] = 1 + ink.index(max(ink))
    return result


def to_pixels(kinds_out, out_w, out_h, background):
    """background: None for transparent RGBA, or an (r, g, b) for opaque RGB."""
    if background is None:
        # transparent pixels carry the orange, so a viewer that scales without
        # premultiplying cannot pull a dark edge in from them
        table = [ORANGE + (0,)] + [c + (255,) for c in PALETTE]
        channels = 4
    else:
        table = [background] + list(PALETTE)
        channels = 3
    out = bytearray()
    for k in kinds_out:
        out += bytes(table[k])
    return write_png(out_w, out_h, out, channels)


def squircle_corner(radius, smoothing=MAC_SMOOTHING, steps=200):
    """The top-right corner of a rounded square with continuous corners (the
    curvature eases in and out where the arc meets the straight sides, as Apple's
    icons do), as (x, y) points, x right and y down from the square's own corner,
    so x runs from -p to 0 and y from 0 to p, where p = (1 + smoothing) * radius is
    how far the curve reaches along each side. The same construction as Figma's
    corner smoothing: a cubic, a circular arc, a cubic."""
    p = (1 + smoothing) * radius
    arc_measure = 90 * (1 - smoothing)
    arc = math.sin(math.radians(arc_measure / 2)) * radius * math.sqrt(2)
    alpha = (90 - arc_measure) / 2
    p3_to_p4 = radius * math.tan(math.radians(alpha / 2))
    beta = 45 * smoothing
    c = p3_to_p4 * math.cos(math.radians(beta))
    d = c * math.tan(math.radians(beta))
    b = (p - arc - c - d) / 3
    a = 2 * b

    def cubic(p0, p1, p2, p3):
        out = []
        for i in range(steps + 1):
            t = i / steps
            u = 1 - t
            out.append((u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
                        u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]))
        return out

    start = (-p, 0.0)
    first = cubic(start, (-p + a, 0.0), (-p + a + b, 0.0), (-p + a + b + c, d))
    a_end = first[-1]
    b_end = (a_end[0] + arc, a_end[1] + arc)
    # the arc: radius `radius`, from a_end to b_end, turning clockwise on the screen
    chord = math.hypot(arc, arc)
    height = math.sqrt(max(radius * radius - chord * chord / 4, 0.0))
    centre = ((a_end[0] + b_end[0]) / 2 - height / math.sqrt(2), (a_end[1] + b_end[1]) / 2 + height / math.sqrt(2))
    a0 = math.atan2(a_end[1] - centre[1], a_end[0] - centre[0])
    a1 = math.atan2(b_end[1] - centre[1], b_end[0] - centre[0])
    arc_points = [(centre[0] + radius * math.cos(a0 + (a1 - a0) * i / steps),
                   centre[1] + radius * math.sin(a0 + (a1 - a0) * i / steps)) for i in range(steps + 1)]
    last = cubic(b_end, (b_end[0] + d, b_end[1] + c), (b_end[0] + d, b_end[1] + b + c),
                 (b_end[0] + d, b_end[1] + a + b + c))
    return first + arc_points[1:] + last[1:]


def tile_edges(side, radius, smoothing=MAC_SMOOTHING):
    """A function from a height y (0 at the tile's top, `side` at its bottom) to the
    tile's left and right edges at that height, for a square tile of this side."""
    points = squircle_corner(radius, smoothing)
    ys = [y for _, y in points]
    reach = points[-1][1]

    def edges(y):
        y = min(y, side - y)                # the shape is the same top and bottom
        if y >= reach:
            return 0.0, float(side)
        i = max(bisect.bisect_right(ys, y), 1)
        (x0, y0), (x1, y1) = points[i - 1], points[min(i, len(points) - 1)]
        x = x0 if y1 == y0 else x0 + (x1 - x0) * (y - y0) / (y1 - y0)
        return -x, side + x                 # x is negative inside the right edge
    return edges


def tile_coverage(side, radius, rows_sub=8):
    """The tile's shape as one byte per pixel, 255 inside and 0 outside, with the
    edge pixels at the share of the pixel the shape covers: the exact horizontal
    reach at eight heights inside every row."""
    edges = tile_edges(side, radius)
    reach = radius * (1 + MAC_SMOOTHING)
    full = bytes([255]) * side
    out = bytearray()
    for j in range(side):
        if j >= reach and j + 1 <= side - reach:
            out += full
            continue
        diff = [0.0] * (side + 2)
        partial = [0.0] * (side + 1)
        for k in range(rows_sub):
            left, right = edges(j + (k + 0.5) / rows_sub)
            i0, i1 = min(int(left), side - 1), min(int(right), side - 1)
            if i0 == i1:
                partial[i0] += right - left
            else:
                partial[i0] += i0 + 1 - left
                partial[i1] += right - i1
                diff[i0 + 1] += 1
                diff[i1] -= 1
        run = 0.0
        for i in range(side):
            run += diff[i]
            out.append(min(255, round((run + partial[i]) * 255 / rows_sub)))
    return out


def blur_shadow(alpha, canvas, deviation, down, factor=4):
    """The drop shadow's opacity (0 to 1) for each canvas pixel: the tile's coverage
    taken `factor` times smaller, blurred by a Gaussian of this deviation (in canvas
    pixels), moved `down` pixels, and read back at full size by linear interpolation.
    A shadow is smooth, so the small size loses nothing. Returns a list of rows."""
    n = canvas // factor
    small = []
    for r in range(n):
        rows = [alpha[(r * factor + k) * canvas:(r * factor + k + 1) * canvas] for k in range(factor)]
        sums = [sum(col) for col in zip(*rows)]
        cols = [sum(sums[c * factor:(c + 1) * factor]) for c in range(n)]
        small.append([v / (255.0 * factor * factor) for v in cols])
    sigma = deviation / factor
    radius = max(1, int(math.ceil(3 * sigma)))
    weights = [math.exp(-(k * k) / (2 * sigma * sigma)) for k in range(-radius, radius + 1)]
    total = sum(weights)
    weights = [w / total for w in weights]

    def blur_rows(rows):
        out = []
        for row in rows:
            acc = [0.0] * n
            for k, w in zip(range(-radius, radius + 1), weights):
                lo, hi = max(0, k), min(n, n + k)
                for i in range(lo, hi):
                    acc[i - k] += w * row[i]
            out.append(acc)
        return out
    small = blur_rows(small)
    small = [list(col) for col in zip(*blur_rows([list(col) for col in zip(*small)]))]

    def taps(pos):
        t = (pos - factor / 2) / factor
        i = min(max(int(math.floor(t)), 0), n - 1)
        j = min(i + 1, n - 1)
        f = min(max(t - i, 0.0), 1.0)
        return i, j, f

    columns = [taps(x + 0.5) for x in range(canvas)]
    stretched = []
    for row in small:
        stretched.append([row[i] * (1 - f) + row[j] * f for i, j, f in columns])
    out = []
    for y in range(canvas):
        i, j, f = taps(y + 0.5 - down)
        a, b = stretched[i], stretched[j]
        out.append([u * (1 - f) + v * f for u, v in zip(a, b)])
    return out


def mac_icon(kinds_tile, canvas=MAC_CANVAS):
    """The Mac app icon as an RGBA PNG: the rounded tile in the icons' background with
    the squid drawn in it (kinds_tile, one class per pixel of a square tile, as
    render() returns), centred on a transparent canvas, over its drop shadow. All the
    measures are those of the 1024 grid, scaled to the canvas."""
    scale = canvas / MAC_CANVAS
    side = round(MAC_TILE * scale)
    if len(kinds_tile) != side * side or (canvas - side) % 2:
        raise SystemExit(f"the tile for a {canvas} canvas is {side} pixels square, with an even margin")
    margin = (canvas - side) // 2
    coverage = tile_coverage(side, MAC_RADIUS * scale)
    alpha = bytearray(canvas * canvas)          # the tile's coverage on the whole canvas
    for j in range(side):
        start = (margin + j) * canvas + margin
        alpha[start:start + side] = coverage[j * side:(j + 1) * side]
    shadow = blur_shadow(alpha, canvas, MAC_SHADOW_BLUR / 2 * scale, MAC_SHADOW_DOWN * scale)
    colours = [BACKGROUND] + list(PALETTE)
    out = bytearray(canvas * canvas * 4)
    for y in range(canvas):
        row = bytearray(canvas * 4)
        row[3::4] = bytes(min(255, round(s * MAC_SHADOW_OPACITY * 255)) for s in shadow[y])
        if margin <= y < margin + side:
            j = y - margin
            for i in range(side):
                x = margin + i
                a = coverage[j * side + i]
                if a == 0:
                    continue
                colour = colours[kinds_tile[j * side + i]]
                if a == 255:
                    row[x * 4:x * 4 + 4] = bytes(colour + (255,))
                    continue
                t = a / 255
                s = row[x * 4 + 3] / 255
                total = t + s * (1 - t)
                row[x * 4:x * 4 + 4] = bytes([round(c * t / total) for c in colour] + [min(255, round(total * 255))])
        out[y * canvas * 4:(y + 1) * canvas * 4] = row
    return write_png(canvas, canvas, out, 4)


def mac_squid_width(phone_scale=PHONE_ICON_SCALE):
    """The squid's drawn width in the Mac icon's tile: the share of the width it has in
    the phone's 512 icon, scaled to the tile."""
    return MAC_TILE * ICON_SQUID_WIDTH[512] * phone_scale / 512


def frame_window(side_out):
    """Square window centred on the squid's bounds, squid 0.893 of its height."""
    bx, by, bw, bh = BOUNDS
    window = bh / WINDOW_SHARE
    scale = side_out / window
    return scale, scale, bx + bw / 2 - window / 2, by + bh / 2 - window / 2


def frame_icon(side_out, squid_width):
    """Squid's solid extent centred on the canvas at the width it had."""
    sx, sy, sw, sh = SOLID
    scale = squid_width / sw
    return scale, scale, sx + sw / 2 - side_out / 2 / scale, sy + sh / 2 - side_out / 2 / scale


def frame_button(out_w, out_h):
    bx, by, bw, bh = BOUNDS
    return out_w / bw, out_h / bh, bx, by


def replace_inline(path, png):
    text = path.read_text(encoding="utf-8")
    pattern = re.compile(r"data:image/png;base64,[A-Za-z0-9+/=]+")
    if len(pattern.findall(text)) != 1:
        raise SystemExit(f"{path.name}: expected exactly one inline PNG")
    uri = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    path.write_text(pattern.sub(lambda m: uri, text), encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Cut every raster copy of the squid logo.")
    parser.add_argument("--phone-scale", type=float, default=PHONE_ICON_SCALE,
                        help="the squid's drawn width in the phone app's icons, as a share of full size (default %(default)s)")
    phone_scale = parser.parse_args(argv).phone_scale
    w, h, kinds = grid_kinds(SOURCE.read_text(encoding="utf-8").split())
    found = solid_extent(w, h, kinds)
    if found != SOLID:
        raise SystemExit(f"the squid's solid extent is {found}, not {SOLID}: update SOLID and BOUNDS")
    assets = APP / "assets"

    for name, side in ICON_SIDES.items():
        scale = phone_scale if name in PHONE_ONLY else 1.0
        out = render(w, h, kinds, side, side, *frame_icon(side, ICON_SQUID_WIDTH[side] * scale))
        (assets / name).write_bytes(to_pixels(out, side, side, BACKGROUND))
        print("wrote", name)

    # the Mac app's icon: the squid in the 824 tile at the width it has in the phone's 512 icon
    tile = MAC_TILE
    mac = render(w, h, kinds, tile, tile, *frame_icon(tile, mac_squid_width(phone_scale)))
    (assets / MAC_ICON).write_bytes(mac_icon(mac))
    print("wrote", MAC_ICON)

    splash = render(w, h, kinds, 640, 640, *frame_window(640))
    (assets / "m-splash-squid.png").write_bytes(to_pixels(splash, 640, 640, None))
    print("wrote m-splash-squid.png")

    lockup = to_pixels(render(w, h, kinds, 192, 192, *frame_window(192)), 192, 192, None)
    replace_inline(APP / "index.html", lockup)
    replace_inline(APP / "m-gate.html", lockup)
    SETUP_MARK.write_bytes(lockup)
    print("wrote the inline lockups in index.html and m-gate.html, and the setup screen's mark.png")

    button = to_pixels(render(w, h, kinds, 123, 120, *frame_button(123, 120)), 123, 120, None)
    replace_inline(APP / "m.html", button)
    print("wrote the inline button in m.html")


if __name__ == "__main__":
    sys.exit(main())
