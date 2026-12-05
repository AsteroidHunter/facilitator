// the audio thread's own scope, for the speech to text worklet (dictation-worklet.js):
// the class a processor extends, with the port it talks to the page on, the call that
// names a processor, and the rate the audio runs at. worklet only, global, types only
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare var sampleRate: number;
