/*
 * The audio thread's half of speech to text (dictation.js). The node in front
 * of it mixes the microphone down to one channel; this gathers that channel
 * into pieces of about 100 ms and hands each to the page, which turns it into
 * the board's 16 kHz 16-bit audio (Dictation.resampler, Dictation.toPcm16).
 * It writes nothing to its output, so the page hears nothing of it. A "stop"
 * from the page ends it. It also says that it exists, at its making, and then how
 * many times the audio thread has called it and how many of those had no input
 * channel ({calls, bare}, a plain object, at its first call and about once a second
 * after), which the page reports with the hold: a numbers-only look at whether the
 * capture step ran at all.
 */
class DictationCapture extends AudioWorkletProcessor {
  declare piece: Float32Array;
  declare filled: number;
  declare stopped: boolean;
  declare calls: number;
  declare bare: number;
  declare every: number;
  constructor(){
    super();
    this.piece = new Float32Array(Math.max(128, Math.round(sampleRate / 10)));
    this.filled = 0;
    this.stopped = false;
    this.calls = 0;
    this.bare = 0;
    // about once a second: a call is one render quantum of 128 samples
    this.every = Math.max(1, Math.round(sampleRate / 128));
    this.port.onmessage = () => { this.stopped = true; };
    this.port.postMessage({ calls: 0, bare: 0 });
  }
  process(inputs: Float32Array[][]){
    if (this.stopped) return false;
    this.calls++;
    const input = inputs[0] && inputs[0][0];
    if (!input) this.bare++;
    if (this.calls === 1 || this.calls % this.every === 0) this.port.postMessage({ calls: this.calls, bare: this.bare });
    if (!input) return true;
    let at = 0;
    while (at < input.length){
      const take = Math.min(input.length - at, this.piece.length - this.filled);
      this.piece.set(input.subarray(at, at + take), this.filled);
      this.filled += take;
      at += take;
      if (this.filled === this.piece.length){
        // the next piece is made before this one goes: handing a piece's memory to
        // the page empties it here, so its length would read 0 after, and empty
        // pieces would be posted without end
        const full = this.piece;
        this.piece = new Float32Array(full.length);
        this.filled = 0;
        this.port.postMessage(full, [full.buffer]);
      }
    }
    return true;
  }
}
registerProcessor("dictation-capture", DictationCapture);
