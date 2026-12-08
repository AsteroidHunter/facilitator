"""The pure functions of the two build tools in app/tools, which have no other
test: the README banner (readme-header/generate.py) and the squid logo cutter
(squid-logo/build_logo.py). Neither does anything when loaded; both use only the
standard library. Their folder names have hyphens, so each is loaded from its
path beside this file.

  png_size      a PNG's width and height from a data URI; text that is not a
                PNG, a first chunk that is not IHDR and a zero side each exit
  widths        mono_width counts every character the same; inter_width adds
                each character's advance and takes AVG_ADVANCE for one it has
                no advance for
  pick          the version, the name and the logo are read from the page's
                text, and a page without one exits naming it
  banner        build_svg sizes the canvas to the wider of the name and the
                version, places the text, escapes the name and version, and
                exits for a logo that is not a PNG
  write_png     the PNG signature, the IHDR size and colour type, the end chunk,
                and pixels that read back the same
  grid_kinds    the squid grid becomes one class per pixel at CELL pixels to a
                block with MARGIN blocks of clear margin; ragged rows, no rows
                and unknown characters exit
  solid_extent  the bounds of the non-background pixels
  render        each output pixel takes the colour most of its source pixels
                are, and is background when more than half of them are
  frames        the squid lands where the lockup, the icon and the button say
  tables        every icon side has a squid width, and the phone icons are
                among the sides
  mac tile      the rounded tile's edges are the same on both sides and at top
                and bottom, reach the full width past the corner, and the corner
                is cut back by the radius and its smoothing
  mac icon      a transparent corner, an opaque background centre, the tile's
                margin, a shadow that is lighter than half and heavier below,
                a tile of the wrong size exits; the squid keeps the phone icon's
                share of the width
  mac icon file the committed m-icon-mac-1024.png is 1024 square with an alpha
                channel, a transparent margin and an 824 tile; the icns step
                reads that file

Every image here is a few invented pixels, in a temporary folder when a file is
needed, except the Mac icon's own file, which is read as committed.

    python3 -B -m unittest tests/test_tool_scripts.py
"""

import base64
import importlib.util
import struct
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent / "tools"


def load(name, relative):
    spec = importlib.util.spec_from_file_location(name, TOOLS / relative)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


generate = load("readme_header_generate", "readme-header/generate.py")
build_logo = load("squid_logo_build_logo", "squid-logo/build_logo.py")


def data_uri(png):
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


LOGO = data_uri(build_logo.write_png(3, 2, bytes(24), 4))


class PngSize(unittest.TestCase):
    def test_width_and_height_of_a_png(self):
        self.assertEqual(generate.png_size(LOGO), (3, 2))
        self.assertEqual(generate.png_size(data_uri(build_logo.write_png(3, 2, bytes(18), 3))), (3, 2))

    def test_text_that_is_not_a_png_exits(self):
        with self.assertRaises(SystemExit):
            generate.png_size(data_uri(b"not a png at all, only text"))

    def test_a_first_chunk_that_is_not_ihdr_exits(self):
        png = build_logo.write_png(3, 2, bytes(24), 4)
        with self.assertRaises(SystemExit):
            generate.png_size(data_uri(png[:12] + b"IDAT" + png[16:]))

    def test_a_zero_side_exits(self):
        png = build_logo.write_png(3, 2, bytes(24), 4)
        for width, height in ((0, 2), (3, 0)):
            with self.subTest(width=width, height=height):
                with self.assertRaises(SystemExit):
                    generate.png_size(data_uri(png[:16] + struct.pack(">II", width, height) + png[24:]))


class Widths(unittest.TestCase):
    def test_mono_width_counts_characters(self):
        self.assertAlmostEqual(generate.mono_width("abc", 10), 3 * generate.MONO_ADVANCE * 10)
        self.assertAlmostEqual(generate.mono_width("", 10), 0)

    def test_inter_width_adds_each_advance(self):
        self.assertAlmostEqual(generate.inter_width("7.", 10), 8.45)
        self.assertAlmostEqual(generate.inter_width("7.", 20), 16.9)

    def test_a_character_with_no_advance_takes_the_average(self):
        self.assertAlmostEqual(generate.inter_width("é", 10), generate.AVG_ADVANCE * 10)
        self.assertAlmostEqual(generate.inter_width("aé", 10), (generate.ADVANCE["a"] + generate.AVG_ADVANCE) * 10)


class Pick(unittest.TestCase):
    def test_the_version_name_and_logo_are_read_from_the_page_text(self):
        extract = generate._extract
        self.assertEqual(extract(generate.VERSION_RE, '<span id="npversion">v1.2.3</span>', "the version", "index.html"), "v1.2.3")
        self.assertEqual(extract(generate.NAME_RE, '<div class="name">Facilitator</div>', "the name", "m-gate.html"), "Facilitator")
        gate = f'<div class="identity">\n  <img alt="" src="{LOGO}">'
        self.assertEqual(extract(generate.LOGO_RE, gate, "the logo", "m-gate.html"), LOGO)

    def test_a_page_without_one_exits_naming_it(self):
        with self.assertRaisesRegex(SystemExit, "Could not read the version from index.html"):
            generate._extract(generate.VERSION_RE, '<span id="npversion">1.2</span>', "the version", "index.html")
        with self.assertRaisesRegex(SystemExit, "Could not read the logo from m-gate.html"):
            generate._extract(generate.LOGO_RE, '<div class="identity"><img src="logo.png">', "the logo", "m-gate.html")


class Banner(unittest.TestCase):
    def test_canvas_and_text_places_for_a_wide_name(self):
        # 168 tall: the logo (128) with the full room above it (32) and a smaller one under
        # it (8), so the README line below sits close
        svg = generate.build_svg("Facilitator", "v1.2.3", LOGO)
        self.assertIn('width="419" height="168" viewBox="0 0 419 168"', svg)
        self.assertIn('aria-label="Facilitator v1.2.3"', svg)
        self.assertIn(f'xlink:href="{LOGO}"', svg)
        self.assertIn('<text class="name" x="184.06" y="86.20">Facilitator</text>', svg)
        self.assertIn('<text class="ver" x="184.06" y="126.60">v1.2.3</text>', svg)

    def test_a_version_wider_than_the_name_sets_the_width(self):
        self.assertIn('width="346" height="168"', generate.build_svg("Hi", "v10.20.30", LOGO))

    def test_the_name_and_version_are_escaped(self):
        svg = generate.build_svg("A&B <i>", "v1.2.3", LOGO)
        self.assertIn("<title>A&amp;B &lt;i&gt; v1.2.3</title>", svg)
        self.assertIn(">A&amp;B &lt;i&gt;</text>", svg)

    def test_a_logo_that_is_not_a_png_exits(self):
        with self.assertRaises(SystemExit):
            generate.build_svg("Facilitator", "v1.2.3", data_uri(b"not a png at all, only text"))


class WritePng(unittest.TestCase):
    def test_signature_size_colour_type_and_end_chunk(self):
        rgba = build_logo.write_png(3, 2, bytes(24), 4)
        rgb = build_logo.write_png(3, 2, bytes(18), 3)
        self.assertTrue(rgba.startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertTrue(rgba.endswith(b"\x00\x00\x00\x00IEND\xaeB`\x82"))
        self.assertEqual(struct.unpack(">IIBB", rgba[16:26]), (3, 2, 8, 6))
        self.assertEqual(struct.unpack(">IIBB", rgb[16:26]), (3, 2, 8, 2))

    def test_pixels_read_back_the_same(self):
        pixels = bytes(range(24))
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "three-by-two.png"
            path.write_bytes(build_logo.write_png(3, 2, pixels, 4))
            self.assertEqual(build_logo.read_png(path), (3, 2, bytearray(pixels)))


class GridKinds(unittest.TestCase):
    def test_codes_block_size_and_margin(self):
        w, h, kinds = build_logo.grid_kinds([".o", "#s"], cell=2, margin=1)
        self.assertEqual((w, h), (8, 8))
        row = lambda y: bytes(kinds[y * w:(y + 1) * w])
        self.assertEqual(row(0), bytes(8))
        self.assertEqual(row(2), bytes([0, 0, 0, 0, 1, 1, 0, 0]))
        self.assertEqual(row(3), row(2))
        self.assertEqual(row(4), bytes([0, 0, 2, 2, 3, 3, 0, 0]))
        self.assertEqual(row(7), bytes(8))

    def test_the_default_block_and_margin(self):
        w, h, kinds = build_logo.grid_kinds(["o"])
        self.assertEqual((w, h), (5 * build_logo.CELL, 5 * build_logo.CELL))
        self.assertEqual(kinds[2 * build_logo.CELL * w + 2 * build_logo.CELL], 1)
        self.assertEqual(kinds[0], 0)

    def test_ragged_rows_exit(self):
        with self.assertRaises(SystemExit):
            build_logo.grid_kinds(["oo", "o"])

    def test_no_rows_exit(self):
        with self.assertRaises(SystemExit):
            build_logo.grid_kinds([])

    def test_an_unknown_character_exits(self):
        with self.assertRaises(SystemExit):
            build_logo.grid_kinds(["ox"])

    def test_the_committed_grid_fills_its_bounds(self):
        rows = build_logo.SOURCE.read_text(encoding="utf-8").split()
        w, h, kinds = build_logo.grid_kinds(rows)
        self.assertEqual((w, h), (75 * build_logo.CELL, 73 * build_logo.CELL))
        self.assertEqual(build_logo.solid_extent(w, h, kinds), build_logo.SOLID)


class SolidExtent(unittest.TestCase):
    def test_one_pixel(self):
        self.assertEqual(build_logo.solid_extent(3, 2, bytearray(b"\0\1\0\0\0\0")), (1, 0, 1, 1))

    def test_ink_in_two_rows_spans_both(self):
        kinds = bytearray([0, 0, 0, 0,
                           0, 2, 0, 0,
                           0, 0, 3, 0])
        self.assertEqual(build_logo.solid_extent(4, 3, kinds), (1, 1, 2, 2))

    def test_ink_everywhere_is_the_whole_picture(self):
        self.assertEqual(build_logo.solid_extent(3, 2, bytearray([1] * 6)), (0, 0, 3, 2))


class Render(unittest.TestCase):
    def test_the_same_size_gives_the_same_classes(self):
        self.assertEqual(build_logo.render(2, 2, bytearray([1, 3, 3, 2]), 2, 2, 1, 1, 0, 0), bytearray([1, 3, 3, 2]))

    def test_an_output_pixel_takes_the_colour_most_of_its_pixels_are(self):
        self.assertEqual(build_logo.render(2, 2, bytearray([1, 2, 2, 2]), 1, 1, 0.5, 0.5, 0, 0), bytearray([2]))

    def test_a_tie_between_inks_goes_to_orange_then_black_then_shine(self):
        self.assertEqual(build_logo.render(2, 1, bytearray([1, 2]), 1, 1, 0.5, 1, 0, 0), bytearray([1]))
        self.assertEqual(build_logo.render(2, 1, bytearray([3, 2]), 1, 1, 0.5, 1, 0, 0), bytearray([2]))

    def test_half_background_is_still_ink_and_more_than_half_is_not(self):
        self.assertEqual(build_logo.render(2, 1, bytearray([1, 0]), 1, 1, 0.5, 1, 0, 0), bytearray([1]))
        self.assertEqual(build_logo.render(3, 1, bytearray([0, 0, 1]), 1, 1, 1 / 3, 1, 0, 0), bytearray([0]))

    def test_source_pixels_outside_the_window_are_dropped(self):
        self.assertEqual(build_logo.render(2, 2, bytearray([1, 3, 3, 2]), 1, 1, 0.5, 0.5, 5, 5), bytearray([0]))


class ToPixels(unittest.TestCase):
    def test_transparent_background_keeps_orange_under_the_clear_pixels(self):
        orange, black, shine = build_logo.ORANGE, build_logo.BLACK, build_logo.SHINE
        expected = build_logo.write_png(
            2, 2, bytes(orange + (0,) + orange + (255,) + black + (255,) + shine + (255,)), 4)
        self.assertEqual(build_logo.to_pixels(bytearray([0, 1, 2, 3]), 2, 2, None), expected)

    def test_an_opaque_background_is_three_channels(self):
        orange, black, shine = build_logo.ORANGE, build_logo.BLACK, build_logo.SHINE
        expected = build_logo.write_png(2, 2, bytes((1, 2, 3) + orange + black + shine), 3)
        self.assertEqual(build_logo.to_pixels(bytearray([0, 1, 2, 3]), 2, 2, (1, 2, 3)), expected)


class Frames(unittest.TestCase):
    def test_window_puts_the_squid_at_its_share_of_the_height_and_centred(self):
        bx, by, bw, bh = build_logo.BOUNDS
        scale_x, scale_y, origin_x, origin_y = build_logo.frame_window(640)
        self.assertAlmostEqual(scale_x, scale_y)
        self.assertAlmostEqual(bh * scale_y, 640 * build_logo.WINDOW_SHARE)
        self.assertAlmostEqual((bx + bw / 2 - origin_x) * scale_x, 320)
        self.assertAlmostEqual((by + bh / 2 - origin_y) * scale_y, 320)

    def test_icon_draws_the_solid_squid_at_the_width_given_and_centred(self):
        sx, sy, sw, sh = build_logo.SOLID
        scale_x, scale_y, origin_x, origin_y = build_logo.frame_icon(192, 166)
        self.assertAlmostEqual(scale_x, scale_y)
        self.assertAlmostEqual(sw * scale_x, 166)
        self.assertAlmostEqual((sx + sw / 2 - origin_x) * scale_x, 96)
        self.assertAlmostEqual((sy + sh / 2 - origin_y) * scale_y, 96)

    def test_button_fills_the_picture_with_the_squids_bounds(self):
        bx, by, bw, bh = build_logo.BOUNDS
        scale_x, scale_y, origin_x, origin_y = build_logo.frame_button(123, 120)
        self.assertEqual((origin_x, origin_y), (bx, by))
        self.assertAlmostEqual(bw * scale_x, 123)
        self.assertAlmostEqual(bh * scale_y, 120)


class Tables(unittest.TestCase):
    def test_every_icon_side_has_a_squid_width_and_the_phone_icons_are_icons(self):
        self.assertEqual(set(build_logo.ICON_SQUID_WIDTH), set(build_logo.ICON_SIDES.values()))
        self.assertTrue(set(build_logo.PHONE_ONLY) <= set(build_logo.ICON_SIDES))


class MacTile(unittest.TestCase):
    SIDE, RADIUS = 206, 46.35               # the 824 tile and its radius at a quarter size

    def test_the_two_sides_and_the_top_and_bottom_are_alike(self):
        edges = build_logo.tile_edges(self.SIDE, self.RADIUS)
        for y in (0.0, 3.5, 20.0, 50.0, 70.0):
            left, right = edges(y)
            self.assertAlmostEqual(left + right, self.SIDE)
            self.assertEqual(edges(self.SIDE - y), (left, right))

    def test_the_tile_is_full_width_past_the_corner_and_cut_back_at_the_top(self):
        edges = build_logo.tile_edges(self.SIDE, self.RADIUS)
        reach = self.RADIUS * (1 + build_logo.MAC_SMOOTHING)
        self.assertEqual(edges(self.SIDE / 2), (0.0, float(self.SIDE)))
        self.assertEqual(edges(reach + 1), (0.0, float(self.SIDE)))
        left, right = edges(0.0)
        self.assertAlmostEqual(left, reach, places=3)        # the curve starts `reach` along the top
        previous = left
        for y in range(1, int(reach)):                       # and comes in smoothly to the side
            now = edges(float(y))[0]
            self.assertLessEqual(now, previous)
            previous = now

    def test_coverage_is_clear_at_the_corner_and_solid_inside_and_mirrored(self):
        side = self.SIDE
        cover = build_logo.tile_coverage(side, self.RADIUS)
        self.assertEqual(len(cover), side * side)
        self.assertEqual(cover[0], 0)
        self.assertEqual(cover[side // 2 * side + side // 2], 255)
        self.assertEqual(cover[side // 2 * side], 255)       # the middle row reaches the tile's edge
        self.assertEqual(cover[side // 2], 255)              # and the middle column its top
        for j, i in ((0, 60), (5, 30), (20, 10), (45, 5)):
            self.assertLessEqual(abs(cover[j * side + i] - cover[j * side + side - 1 - i]), 1)
            self.assertLessEqual(abs(cover[j * side + i] - cover[(side - 1 - j) * side + i]), 1)


class MacIcon(unittest.TestCase):
    CANVAS = 256                            # a quarter of 1024: tile 206, margin 25

    def drawn(self):
        side = round(build_logo.MAC_TILE * self.CANVAS / build_logo.MAC_CANVAS)
        png = build_logo.mac_icon(bytearray(side * side), self.CANVAS)   # an empty tile: all background
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "icon.png"
            path.write_bytes(png)
            w, h, px = build_logo.read_png(path)
        self.assertEqual((w, h), (self.CANVAS, self.CANVAS))
        return side, (self.CANVAS - side) // 2, lambda x, y: tuple(px[(y * w + x) * 4:(y * w + x) * 4 + 4])

    def test_the_png_is_rgba_at_the_canvas_size(self):
        png = build_logo.mac_icon(bytearray(206 * 206), self.CANVAS)
        self.assertEqual(struct.unpack(">IIBB", png[16:26]), (self.CANVAS, self.CANVAS, 8, 6))

    def test_the_corners_of_the_canvas_are_transparent_and_the_centre_is_the_background(self):
        side, margin, at = self.drawn()
        last = self.CANVAS - 1
        for x, y in ((0, 0), (last, 0), (0, last), (last, last), (self.CANVAS // 2, 0), (0, self.CANVAS // 2)):
            self.assertEqual(at(x, y)[3], 0, f"({x}, {y}) is not transparent")
        self.assertEqual(at(self.CANVAS // 2, self.CANVAS // 2), build_logo.BACKGROUND + (255,))
        self.assertLess(at(margin + 2, margin + 2)[3], 255)       # the tile's own corner is cut

    def test_the_tile_is_opaque_to_its_edge_in_the_middle_row_and_column_and_the_margin_is_not(self):
        side, margin, at = self.drawn()
        mid = self.CANVAS // 2
        self.assertEqual(at(margin, mid)[3], 255)
        self.assertEqual(at(margin + side - 1, mid)[3], 255)
        self.assertEqual(at(mid, margin)[3], 255)
        self.assertEqual(at(mid, margin + side - 1)[3], 255)
        self.assertLess(at(margin - 1, mid)[3], 255)
        self.assertLess(at(mid, margin - 1)[3], 255)
        self.assertLess(at(mid, margin + side)[3], 255)

    def test_the_shadow_is_lighter_than_half_and_heavier_below_than_above(self):
        side, margin, at = self.drawn()
        mid = self.CANVAS // 2
        outside = [at(x, y)[3] for y in range(self.CANVAS) for x in range(self.CANVAS)
                   if not (margin <= x < margin + side and margin <= y < margin + side)]
        self.assertLessEqual(max(outside), 128)            # black at 50% at most
        self.assertGreater(at(mid, margin + side + 3)[3], at(mid, margin - 4)[3])
        self.assertGreater(at(mid, margin + side + 3)[3], 0)

    def test_a_tile_of_the_wrong_size_exits(self):
        with self.assertRaises(SystemExit):
            build_logo.mac_icon(bytearray(10), self.CANVAS)

    def test_the_squid_keeps_the_phone_icons_share_of_the_width(self):
        width = build_logo.mac_squid_width()
        phone = build_logo.ICON_SQUID_WIDTH[512] * build_logo.PHONE_ICON_SCALE
        self.assertAlmostEqual(width / build_logo.MAC_TILE, phone / 512)
        self.assertLess(width, build_logo.MAC_TILE)
        self.assertAlmostEqual(build_logo.mac_squid_width(0.5), build_logo.mac_squid_width() * 0.5 / build_logo.PHONE_ICON_SCALE)


class MacIconFile(unittest.TestCase):
    ASSETS = TOOLS.parent / "assets"
    ICNS_STEP = TOOLS.parent.parent / "desktop" / "shared" / "icon" / "make_icns.py"

    def test_the_committed_icon_is_1024_square_rgba_with_a_transparent_margin_and_an_824_tile(self):
        path = self.ASSETS / build_logo.MAC_ICON
        with path.open("rb") as handle:
            head = handle.read(26)
        self.assertEqual(struct.unpack(">IIBB", head[16:26]), (1024, 1024, 8, 6))   # 8-bit, colour type 6: RGBA
        w, h, px = build_logo.read_png(path)

        def at(x, y):
            return tuple(px[(y * w + x) * 4:(y * w + x) * 4 + 4])
        for x, y in ((0, 0), (1023, 0), (0, 1023), (1023, 1023)):
            self.assertEqual(at(x, y)[3], 0)
        opaque_row = [x for x in range(w) if at(x, 512)[3] == 255]
        opaque_col = [y for y in range(h) if at(512, y)[3] == 255]
        self.assertEqual((opaque_row[0], opaque_row[-1]), (100, 923))            # 100 px margin, 824 wide
        self.assertEqual((opaque_col[0], opaque_col[-1]), (100, 923))
        self.assertEqual(at(300, 300), build_logo.BACKGROUND + (255,))         # inside the tile, away from the squid

    def test_the_icns_step_reads_that_file(self):
        spec = importlib.util.spec_from_file_location("make_icns", self.ICNS_STEP)
        step = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(step)
        self.assertEqual(step.SOURCE.name, build_logo.MAC_ICON)
        self.assertEqual(step.SOURCE.parent, self.ASSETS)


if __name__ == "__main__":
    unittest.main()
