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
  classify      a source pixel is background below alpha 128, else the palette
                colour nearest to it
  solid_extent  the bounds of the non-background pixels
  render        each output pixel takes the colour most of its source pixels
                are, and is background when more than half of them are
  frames        the squid lands where the lockup, the icon and the button say
  tables        every icon side has a squid width, and the phone icons are
                among the sides

Every image here is a few invented pixels, in a temporary folder when a file is
needed.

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
        svg = generate.build_svg("Facilitator", "v1.2.3", LOGO)
        self.assertIn('width="419" height="192" viewBox="0 0 419 192"', svg)
        self.assertIn('aria-label="Facilitator v1.2.3"', svg)
        self.assertIn(f'xlink:href="{LOGO}"', svg)
        self.assertIn('<text class="name" x="184.06" y="86.20">Facilitator</text>', svg)
        self.assertIn('<text class="ver" x="184.06" y="126.60">v1.2.3</text>', svg)

    def test_a_version_wider_than_the_name_sets_the_width(self):
        self.assertIn('width="346" height="192"', generate.build_svg("Hi", "v10.20.30", LOGO))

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


class Classify(unittest.TestCase):
    def test_orange_and_a_transparent_pixel(self):
        self.assertEqual(build_logo.classify(2, 1, bytes([255, 156, 46, 255, 0, 0, 0, 0])), b"\x01\x00")

    def test_alpha_128_is_ink_and_127_is_not(self):
        self.assertEqual(build_logo.classify(2, 1, bytes([255, 156, 46, 128, 255, 156, 46, 127])), b"\x01\x00")

    def test_a_pixel_takes_the_nearest_palette_colour(self):
        pixels = bytes([250, 150, 40, 255, 128, 0, 0, 255, 255, 255, 255, 255])
        self.assertEqual(build_logo.classify(3, 1, pixels), b"\x01\x02\x03")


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


if __name__ == "__main__":
    unittest.main()
