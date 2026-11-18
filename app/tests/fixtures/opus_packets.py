"""Opus packets for the tests, made in memory with AudioToolbox's own encoder
through ctypes (the board decodes with the same framework, opus_audio.py), so
no binary file is committed. Not a test.

    voice(seconds)        a made-up voice, 16 kHz 16-bit mono PCM bytes: a
                          pitch that glides, harmonics shaped by three
                          formants, in syllables with a pause between them
    encode(pcm)           the 20 ms Opus packets of PCM, at 24 kbit/s as the
                          phone's encoder makes them: 100 packets for 2 s
    framed(packets)       packets as a /speech/audio body: each led by its
                          length in two bytes, little-endian
    packets(seconds)      voice(seconds), encoded
"""

from __future__ import annotations

import array
import ctypes
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import opus_audio  # noqa: E402
from opus_audio import RATE, FRAMES  # noqa: E402

_BITRATE = 0x62726174       # kAudioConverterEncodeBitRate, 'brat'
_NONE_NOW = opus_audio._NONE_NOW
BITRATE = 24000             # bit/s, the phone's setting


def voice(seconds: float, noise: float = 0.0, seed: int = 7) -> bytes:
    """A made-up voice: its pitch glides between 100 and 140 Hz, its harmonics
    follow three formants (500, 1,500 and 2,500 Hz), and it speaks in syllables of
    about 300 ms with 100 ms of quiet between them. noise adds that fraction of the
    voice's loudness of seeded noise."""
    count = int(seconds * RATE)
    out = array.array("h")
    rnd = random.Random(seed)
    phase = 0.0
    for i in range(count):
        t = i / RATE
        f0 = 120 + 20 * math.sin(2 * math.pi * 0.8 * t)
        phase += 2 * math.pi * f0 / RATE
        slot = t % 0.4
        gate = 0.0 if slot > 0.3 else min(1.0, slot / 0.03, (0.3 - slot) / 0.03)
        total = 0.0
        for k in range(1, 31):
            f = k * f0
            if f > 7000:
                break
            shape = sum(math.exp(-((f - peak) / width) ** 2) for peak, width in ((500, 300), (1500, 400), (2500, 500)))
            total += shape * math.sin(k * phase) / k ** 0.5
        sample = 3500 * gate * total + noise * 1500 * rnd.uniform(-1, 1)
        out.append(max(-32768, min(32767, int(sample))))
    if sys.byteorder == "big":
        out.byteswap()
    return out.tobytes()


def encode(pcm: bytes, bitrate: int = BITRATE, tail: int = 0) -> list[bytes]:
    """The 20 ms Opus packets of 16 kHz 16-bit mono PCM, at bitrate: a packet
    for every 20 ms. The encoder keeps its last few milliseconds inside it, as it
    does for the phone's page until it is flushed; tail is how many packets of
    silence follow the audio to bring them out."""
    lib = opus_audio.toolbox()
    ref = ctypes.c_void_p()
    source, target = opus_audio.pcm_format(), opus_audio.opus_format()
    status = lib.AudioConverterNew(ctypes.byref(source), ctypes.byref(target), ctypes.byref(ref))
    if status != 0:
        raise OSError(f"no Opus encoder (AudioConverterNew {status})")
    try:
        rate = ctypes.c_uint32(bitrate)
        status = lib.AudioConverterSetProperty(ref, _BITRATE, 4, ctypes.byref(rate))
        if status != 0:
            raise OSError(f"the encoder refused {bitrate} bit/s ({status})")
        todo = bytes(pcm) + bytes(tail * FRAMES * 2)
        at = [0]
        keep: list = []

        def give(_ref, packets, data, _descriptions, _user):
            left = (len(todo) - at[0]) // 2
            if left <= 0:
                packets[0] = 0
                return _NONE_NOW
            frames = min(packets[0], left)
            chunk = ctypes.create_string_buffer(todo[at[0]:at[0] + frames * 2], frames * 2)
            keep[:] = [chunk]
            at[0] += frames * 2
            data[0].count = 1
            data[0].buffers[0].channels = 1
            data[0].buffers[0].size = frames * 2
            data[0].buffers[0].data = ctypes.addressof(chunk)
            packets[0] = frames
            return 0

        callback = opus_audio._INPUT(give)
        out: list[bytes] = []
        while True:
            room = 16
            space = ctypes.create_string_buffer(room * opus_audio.PACKET_MAX)
            described = (opus_audio._PacketDescription * room)()
            data = opus_audio._BufferList(1, (opus_audio._Buffer * 1)(
                opus_audio._Buffer(1, room * opus_audio.PACKET_MAX, ctypes.addressof(space))))
            made = ctypes.c_uint32(room)
            status = lib.AudioConverterFillComplexBuffer(ref, callback, None, ctypes.byref(made),
                                                         ctypes.byref(data), described)
            if status not in (0, _NONE_NOW):
                raise OSError(f"the encoder failed ({status})")
            for d in described[:made.value]:
                out.append(space.raw[d.start:d.start + d.size])
            if not made.value:
                break
        return out
    finally:
        lib.AudioConverterDispose(ref)


def framed(packets: list[bytes]) -> bytes:
    """packets as a body of the audio and end routes: each led by its length in two bytes, little-endian."""
    return b"".join(len(p).to_bytes(2, "little") + p for p in packets)


def packets(seconds: float, noise: float = 0.0) -> list[bytes]:
    return encode(voice(seconds, noise))
