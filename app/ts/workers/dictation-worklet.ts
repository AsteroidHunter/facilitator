/*
 * The audio thread's half of speech to text (dictation.js). The node in front
 * of it mixes the microphone down to one channel; this gathers that channel
 * into pieces of about 100 ms and hands each to the page, which turns it into
 * the board's 16 kHz 16-bit audio (Dictation.resampler, Dictation.toPcm16).
 * It writes nothing to its output, so the page hears nothing of it. A "stop"
 * from the page ends it.
 */
class DictationCapture extends AudioWorkletProcessor {
  declare piece: Float32Array;
  declare filled: number;
  declare stopped: boolean;
  constructor(){
    super();
    this.piece = new Float32Array(Math.max(128, Math.round(sampleRate / 10)));
    this.filled = 0;
    this.stopped = false;
    this.port.onmessage = () => { this.stopped = true; };
  }
  process(inputs: Float32Array[][]){
    if (this.stopped) return false;
    const input = inputs[0] && inputs[0][0];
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
