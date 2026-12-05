"""Opus audio for the speech to text sessions (speech_to_text.py): the phone
may send its voice as Opus, about a tenth the size of the 16 kHz 16-bit PCM
the providers take, and the board turns it back into that PCM here, with the
Opus decoder macOS already has (AudioToolbox, reached with ctypes: nothing to
install). Cartesia takes no compressed audio at all, so the board decodes for
every provider and each gets exactly what it gets from a page that sends PCM.

A body of Opus is a run of packets, each led by its length in two bytes,
little-endian: [length][packet][length][packet]... Each packet is one Opus
packet as the phone's WebCodecs encoder made it (RFC 6716), usually 20 ms of
16 kHz audio. Opus carries state from packet to packet, so a session has one
Decoder and every packet goes through it once, in order.

  split(body)      the packets of a body, [] for an empty one, None for a body
                   that is not made of whole packets
  samples(packet)  how many 16 kHz samples a packet stands for, from its first
                   byte, or 0 for one too short to read
  Decoder          one converter: decode(packets) -> PCM bytes; a packet that
                   gives no sound is dropped and counted (bad, and streak for
                   those in a row)
  available()      whether this computer can decode Opus (a Mac can)
"""

from __future__ import annotations

import ctypes
import sys

RATE = 16000                # the sample rate the audio is decoded to
PACKET_MAX = 1275           # bytes: the largest packet of one frame (RFC 6716, section 3.2)
FRAMES = 320                # samples of the 20 ms packets the phone makes (16 kHz)
SLACK = 960                 # samples of room left in an answer beyond the packet's own (60 ms)
LONGEST = 1920              # samples: no packet is longer than 120 ms (RFC 6716, section 3.2)

_TOOLBOX = "/System/Library/Frameworks/AudioToolbox.framework/AudioToolbox"
_OPUS = 0x6F707573          # kAudioFormatOpus, 'opus'
_LINEAR_PCM = 0x6C70636D    # kAudioFormatLinearPCM, 'lpcm'
_PCM_S16 = 0x4 | 0x8        # kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked
_NONE_NOW = 0x6E6F6E65      # the input callback's own status for "no packet now" ('none')


class _Format(ctypes.Structure):
    """AudioStreamBasicDescription."""
    _fields_ = [("rate", ctypes.c_double), ("format", ctypes.c_uint32), ("flags", ctypes.c_uint32),
                ("bytes_per_packet", ctypes.c_uint32), ("frames_per_packet", ctypes.c_uint32),
                ("bytes_per_frame", ctypes.c_uint32), ("channels", ctypes.c_uint32),
                ("bits", ctypes.c_uint32), ("reserved", ctypes.c_uint32)]


class _PacketDescription(ctypes.Structure):
    """AudioStreamPacketDescription."""
    _fields_ = [("start", ctypes.c_int64), ("frames", ctypes.c_uint32), ("size", ctypes.c_uint32)]


class _Buffer(ctypes.Structure):
    """AudioBuffer."""
    _fields_ = [("channels", ctypes.c_uint32), ("size", ctypes.c_uint32), ("data", ctypes.c_void_p)]


class _BufferList(ctypes.Structure):
    """AudioBufferList with its one buffer."""
    _fields_ = [("count", ctypes.c_uint32), ("buffers", _Buffer * 1)]


# OSStatus input(AudioConverterRef, UInt32 *packets, AudioBufferList *data,
#                AudioStreamPacketDescription **descriptions, void *user)
_INPUT = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32),
                          ctypes.POINTER(_BufferList), ctypes.POINTER(ctypes.POINTER(_PacketDescription)),
                          ctypes.c_void_p)

_toolbox = None


def toolbox():
    """AudioToolbox with the signatures this file calls, loaded once. OSError
    off a Mac."""
    global _toolbox
    if _toolbox is None:
        if sys.platform != "darwin":
            raise OSError("Opus is decoded with macOS's AudioToolbox")
        lib = ctypes.CDLL(_TOOLBOX)
        lib.AudioConverterNew.argtypes = [ctypes.POINTER(_Format), ctypes.POINTER(_Format),
                                          ctypes.POINTER(ctypes.c_void_p)]
        lib.AudioConverterNew.restype = ctypes.c_int32
        lib.AudioConverterDispose.argtypes = [ctypes.c_void_p]
        lib.AudioConverterDispose.restype = ctypes.c_int32
        lib.AudioConverterFillComplexBuffer.argtypes = [
            ctypes.c_void_p, _INPUT, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32),
            ctypes.POINTER(_BufferList), ctypes.POINTER(_PacketDescription)]
        lib.AudioConverterFillComplexBuffer.restype = ctypes.c_int32
        lib.AudioConverterSetProperty.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32,
                                                  ctypes.c_void_p]
        lib.AudioConverterSetProperty.restype = ctypes.c_int32
        _toolbox = lib
    return _toolbox


def opus_format(channels: int = 1) -> _Format:
    """Opus at 16 kHz, 20 ms to a packet."""
    return _Format(float(RATE), _OPUS, 0, 0, FRAMES, 0, channels, 0, 0)


def pcm_format(channels: int = 1) -> _Format:
    """Signed 16-bit packed little-endian PCM at 16 kHz."""
    return _Format(float(RATE), _LINEAR_PCM, _PCM_S16, 2 * channels, 1, 2 * channels, channels, 16, 0)


def split(body: bytes) -> list[bytes] | None:
    """The packets of a body made of [2-byte little-endian length][packet]
    repeated: [] for an empty body, and None when a length is 0, is over
    PACKET_MAX or runs past the end, or a single byte is left over."""
    packets: list[bytes] = []
    at, end = 0, len(body)
    while at < end:
        if at + 2 > end:
            return None
        size = body[at] | body[at + 1] << 8
        at += 2
        if size == 0 or size > PACKET_MAX or at + size > end:
            return None
        packets.append(bytes(body[at:at + size]))
        at += size
    return packets


# the length of one frame, in 16 kHz samples, by the config in a packet's first byte (RFC 6716,
# section 3.1): SILK-only 10, 20, 40 or 60 ms; hybrid 10 or 20 ms; CELT-only 2.5, 5, 10 or 20 ms
_FRAME = [160, 320, 640, 960] * 3 + [160, 320] * 2 + [40, 80, 160, 320] * 4


def samples(packet: bytes) -> int:
    """How many 16 kHz samples a packet stands for, from its first byte: its
    frame length (config) times its frames, which code 0 gives as one, codes 1
    and 2 as two and code 3 reads from the packet's second byte. 0 for a packet
    too short to read, and for one that says it has no frames."""
    if not packet:
        return 0
    first = packet[0]
    code = first & 3
    if code == 0:
        frames = 1
    elif code < 3:
        frames = 2
    elif len(packet) < 2:
        return 0
    else:
        frames = packet[1] & 0x3F
    return _FRAME[first >> 3] * frames


class Decoder:
    """Opus to 16 kHz 16-bit mono PCM through one AudioToolbox converter: its
    source is Opus (16 kHz, 320 samples a packet) and its destination PCM at
    the same rate, so no rate converter sits in the chain. One converter is
    used for one session, in order, and only on the board's loop thread.

    decode hands the converter its packets one at a time, and its input
    callback answers a status of its own when none is left, so the converter
    gives back what it has and waits (the pattern that makes decoding a few
    packets at a time the same, byte for byte, as decoding them all at once).
    A packet that is not one (too short to read, or longer than Opus allows) or
    that the converter gives no sound for (it takes such a packet and answers
    nothing, and says nothing of it) is dropped and counted: bad in all, and
    streak since the last one that decoded. The packets after it decode as they
    do."""

    def __init__(self) -> None:
        self.bad = 0                    # packets that gave no sound
        self.streak = 0                 # packets in a row that gave none, up to now
        self._lib = toolbox()
        self._ref = ctypes.c_void_p()
        source, target = opus_format(), pcm_format()
        status = self._lib.AudioConverterNew(ctypes.byref(source), ctypes.byref(target), ctypes.byref(self._ref))
        if status != 0 or not self._ref.value:
            raise OSError(f"no Opus decoder (AudioConverterNew {status})")
        self._waiting: bytes | None = None      # the packet the converter is to be handed next
        self._buffer = None                     # the packet it was handed last, which it may still read
        self._description = _PacketDescription()
        # the callback and the buffer it hands over stay referenced for the converter's life
        self._input = _INPUT(self._give)

    def _give(self, _ref, packets, data, descriptions, _user) -> int:
        packet, self._waiting = self._waiting, None
        if packet is None:
            packets[0] = 0
            return _NONE_NOW
        self._buffer = ctypes.create_string_buffer(packet, len(packet))
        self._description.start = 0
        self._description.frames = 0
        self._description.size = len(packet)
        data[0].count = 1
        data[0].buffers[0].channels = 1
        data[0].buffers[0].size = len(packet)
        data[0].buffers[0].data = ctypes.addressof(self._buffer)
        descriptions[0] = ctypes.pointer(self._description)
        packets[0] = 1
        return 0

    def decode(self, packets: list[bytes]) -> bytes:
        """The PCM of the packets, in order. A packet that gives no sound
        gives nothing and is counted (bad, streak)."""
        if not self._ref.value:
            return b""
        out = bytearray()
        for packet in packets:
            if not 0 < samples(packet) <= LONGEST:
                self._lost()
                continue
            self._waiting = packet
            room = max(samples(packet), FRAMES) + SLACK
            pcm = ctypes.create_string_buffer(room * 2)
            data = _BufferList(1, (_Buffer * 1)(_Buffer(1, room * 2, ctypes.addressof(pcm))))
            frames = ctypes.c_uint32(room)
            status = self._lib.AudioConverterFillComplexBuffer(
                self._ref, self._input, None, ctypes.byref(frames), ctypes.byref(data), None)
            self._waiting = None
            made = min(frames.value, room) if status in (0, _NONE_NOW) else 0
            if made:
                out += pcm.raw[:made * 2]
                self.streak = 0
            else:
                self._lost()
        return bytes(out)

    def _lost(self) -> None:
        self.bad += 1
        self.streak += 1

    def close(self) -> None:
        """Disposes the converter, once."""
        ref, self._ref = self._ref, ctypes.c_void_p()
        if ref.value:
            self._lib.AudioConverterDispose(ref)
        self._waiting = self._buffer = None

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass


_available: bool | None = None


def available() -> bool:
    """Whether a Decoder can be made: tried once and kept. False off a Mac."""
    global _available
    if _available is None:
        try:
            Decoder().close()
            _available = True
        except Exception:
            _available = False
    return _available
