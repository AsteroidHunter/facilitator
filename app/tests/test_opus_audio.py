"""Opus audio on the board (opus_audio.py): the framing of a body of packets, the
length of a packet, and the decoder macOS's AudioToolbox gives, against packets
made in memory with the same framework's own encoder (fixtures/opus_packets.py:
no binary file is committed, nothing leaves this Mac).

  split      a body of [2-byte length][packet] runs is cut into its packets; the
             empty body is no packets; a zero length, one over 1,275, one that
             runs past the end and a stray last byte are refused
  samples    a packet's length in 16 kHz samples, from its first byte: 20 ms
             SILK wideband is 320, codes 1, 2 and 3 give their frame counts
  decode     2 s of voice at 24 kbit/s decodes to the same length (within half a
             percent) and the same loudness in every 100 Hz band the voice has;
             a few packets at a time give, byte for byte, what all at once give;
             a packet that gives no sound is dropped and counted and the next
             good one decodes; closing twice is harmless and 200 decoders made
             and closed run clean

    python3 -B -m unittest tests/test_opus_audio.py -v
"""

import array
import cmath
import math
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "fixtures"))
sys.path.insert(0, str(HERE.parent))

import opus_audio  # noqa: E402

try:
    import opus_packets  # noqa: E402
except ImportError:
    opus_packets = None


def fft(x):
    n = len(x)
    if n == 1:
        return x
    even, odd = fft(x[0::2]), fft(x[1::2])
    twist = [cmath.exp(-2j * math.pi * k / n) * odd[k] for k in range(n // 2)]
    return [even[k] + twist[k] for k in range(n // 2)] + [even[k] - twist[k] for k in range(n // 2)]


def band_energies(pcm, size=512):
    """The energy of each 100 Hz band (0 to 8 kHz) summed over the frames that are voiced
    (root mean square over 800), each frame Hann-windowed."""
    samples = array.array("h")
    samples.frombytes(pcm)
    bands = [0.0] * 80
    for start in range(0, len(samples) - size, size):
        frame = samples[start:start + size]
        if math.sqrt(sum(v * v for v in frame) / size) < 800:
            continue
        spectrum = fft([frame[i] * (0.5 - 0.5 * math.cos(2 * math.pi * i / size)) for i in range(size)])
        for k in range(size // 2):
            bands[min(79, int(k * 16000 / size // 100))] += abs(spectrum[k]) ** 2
    return bands


class Split(unittest.TestCase):
    def test_a_body_of_whole_packets_is_cut_into_them_and_the_empty_body_is_none(self):
        body = b"\x03\x00abc" + b"\x01\x00z" + b"\xfb\x04" + b"q" * 1275
        self.assertEqual(opus_audio.split(body), [b"abc", b"z", b"q" * 1275])
        self.assertEqual(opus_audio.split(b""), [])
        self.assertEqual(opus_audio.split(b"\x01\x00a"), [b"a"])

    def test_a_body_that_is_not_whole_packets_is_refused(self):
        for name, body in (("a zero length", b"\x00\x00"),
                           ("a zero length after a packet", b"\x01\x00a\x00\x00"),
                           ("a length over 1,275", b"\xfc\x04" + b"q" * 1276),
                           ("a length past the end", b"\x05\x00abc"),
                           ("a length with no packet", b"\x02\x00"),
                           ("a stray last byte", b"\x01\x00a\x07"),
                           ("one byte", b"\x01")):
            with self.subTest(name):
                self.assertIsNone(opus_audio.split(body))

    def test_a_piece_the_phone_makes_is_whole_packets(self):
        packets = opus_packets.packets(0.5)
        self.assertEqual(opus_audio.split(opus_packets.framed(packets)), packets)


class Samples(unittest.TestCase):
    def test_a_20_ms_silk_wideband_packet_is_320_samples(self):
        self.assertEqual(opus_audio.samples(bytes([9 << 3, 0, 0])), 320)
        # what the encoder really makes, at 24 kbit/s
        self.assertEqual({opus_audio.samples(p) for p in opus_packets.packets(0.4)}, {320})

    def test_every_config_gives_its_frame_length(self):
        # SILK-only: 10, 20, 40, 60 ms; hybrid: 10, 20 ms; CELT-only: 2.5, 5, 10, 20 ms (16 kHz samples)
        want = {0: 160, 1: 320, 2: 640, 3: 960, 8: 160, 11: 960, 12: 160, 13: 320, 14: 160, 15: 320,
                16: 40, 17: 80, 18: 160, 19: 320, 28: 40, 31: 320}
        for config, samples in want.items():
            with self.subTest(config=config):
                self.assertEqual(opus_audio.samples(bytes([config << 3, 0, 0])), samples)

    def test_codes_1_2_and_3_give_their_frame_counts(self):
        wide = 9 << 3
        self.assertEqual(opus_audio.samples(bytes([wide | 1, 0, 0])), 640)
        self.assertEqual(opus_audio.samples(bytes([wide | 2, 1, 0, 0])), 640)
        self.assertEqual(opus_audio.samples(bytes([wide | 3, 0x03, 0, 0])), 960)
        self.assertEqual(opus_audio.samples(bytes([wide | 3, 0x80 | 0x40 | 0x06, 0, 0])), 6 * 320)

    def test_a_packet_too_short_to_read_is_none_of_it(self):
        self.assertEqual(opus_audio.samples(b""), 0)
        self.assertEqual(opus_audio.samples(bytes([(9 << 3) | 3])), 0)         # code 3 with no frame count
        self.assertEqual(opus_audio.samples(bytes([(9 << 3) | 3, 0x00])), 0)    # a count of no frames


@unittest.skipUnless(sys.platform == "darwin", "Opus is decoded with macOS's AudioToolbox")
class Decoding(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.voice = opus_packets.voice(2)
        cls.packets = opus_packets.encode(cls.voice)

    def test_a_decoder_can_be_made_here(self):
        self.assertTrue(opus_audio.available())

    def test_the_packets_are_about_a_tenth_of_the_audio(self):
        wire = len(opus_packets.framed(self.packets))
        self.assertEqual(len(self.packets), 100)
        self.assertLess(wire, len(self.voice) / 10)
        noisy = opus_packets.framed(opus_packets.packets(2, noise=0.5))
        self.assertLess(len(noisy) / 2, 3200)       # bytes a second, noise and all: under a tenth of 32,000

    def test_two_seconds_round_trip_to_the_same_length_and_the_same_loudness_in_every_band(self):
        decoder = opus_audio.Decoder()
        try:
            pcm = decoder.decode(self.packets)
        finally:
            decoder.close()
        samples = len(pcm) // 2
        self.assertEqual(len(pcm) % 2, 0)
        self.assertLess(abs(samples - 32000) / 32000, 0.005, samples)       # the codec's start-up is 2.5 ms
        self.assertEqual((decoder.bad, decoder.streak), (0, 0))
        before, after = band_energies(self.voice), band_energies(pcm)
        loudest = max(before)
        checked = 0
        for band in range(80):
            if before[band] < loudest * 1e-4:       # the voice has nothing here: only the codec's own floor
                continue
            checked += 1
            db = 10 * math.log10(after[band] / before[band])
            self.assertLess(abs(db), 4, f"{band * 100} Hz band is {db:.1f} dB off")
        self.assertGreaterEqual(checked, 30)        # the bands up to 3 kHz and more

    def test_a_few_packets_at_a_time_decode_byte_for_byte_as_all_at_once(self):
        whole = opus_audio.Decoder()
        try:
            want = whole.decode(self.packets)
        finally:
            whole.close()
        for step in (1, 10, 37):
            with self.subTest(step=step):
                piece = opus_audio.Decoder()
                try:
                    got = b"".join(piece.decode(self.packets[i:i + step]) for i in range(0, len(self.packets), step))
                finally:
                    piece.close()
                self.assertEqual(got, want)

    def test_a_packet_that_gives_no_sound_is_dropped_and_counted_and_the_next_good_one_decodes(self):
        bad = [b"\x49" + b"\x00" * 5,       # code 1 with an odd length: not two equal frames
               b"\x4a\xfc",                 # code 2 whose first frame runs past the packet
               b"\xff\xff\xff",             # 63 frames, longer than Opus allows
               b"\x4b"]                     # code 3 with no frame count
        decoder = opus_audio.Decoder()
        try:
            head = decoder.decode(self.packets[:5])
            self.assertEqual(decoder.decode(bad), b"")
            self.assertEqual((decoder.bad, decoder.streak), (4, 4))
            tail = decoder.decode(self.packets[5:10])
            self.assertEqual((decoder.bad, decoder.streak), (4, 0))
            self.assertEqual(len(tail), 5 * 320 * 2)
            # and what came after the bad ones is what would have come without them
            clean = opus_audio.Decoder()
            try:
                self.assertEqual(head + tail, clean.decode(self.packets[:10]))
            finally:
                clean.close()
        finally:
            decoder.close()

    def test_the_streak_counts_packets_in_a_row_and_starts_over_with_one_that_decodes(self):
        decoder = opus_audio.Decoder()
        try:
            decoder.decode(self.packets[:2])
            decoder.decode([b"\x4a\xfc"] * 3)
            decoder.decode(self.packets[2:3])
            decoder.decode([b"\x4a\xfc"] * 2)
            self.assertEqual((decoder.bad, decoder.streak), (5, 2))
        finally:
            decoder.close()

    def test_a_closed_decoder_decodes_nothing_and_closing_twice_is_harmless(self):
        decoder = opus_audio.Decoder()
        decoder.close()
        decoder.close()
        self.assertEqual(decoder.decode(self.packets[:3]), b"")

    def test_two_hundred_decoders_made_and_closed_run_clean(self):
        want = None
        for n in range(200):
            decoder = opus_audio.Decoder()
            try:
                pcm = decoder.decode(self.packets[:6])
            finally:
                decoder.close()
            want = want or pcm
            self.assertEqual(pcm, want, n)
        self.assertEqual(len(want), 6 * 320 * 2 - 80)

    def test_thousands_of_packets_through_one_decoder_run_clean(self):
        decoder = opus_audio.Decoder()
        try:
            total = 0
            for _ in range(50):
                total += len(decoder.decode(self.packets))
            self.assertEqual(total, 50 * 100 * 320 * 2 - 80)
            self.assertEqual(decoder.bad, 0)
        finally:
            decoder.close()


if __name__ == "__main__":
    unittest.main()
