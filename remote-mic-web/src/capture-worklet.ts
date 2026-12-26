// Runs on the audio thread. Passes raw samples to the page only while the copy is being recorded.
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class Capture extends AudioWorkletProcessor {
  private on = false;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<{ on: boolean }>) => (this.on = e.data.on);
    this.port.postMessage({ rate: sampleRate });
  }
  process(inputs: Float32Array[][]) {
    const input = inputs[0];
    if (this.on && input && input.length) this.port.postMessage({ chans: input.map((c) => c.slice()) });
    return true;
  }
}
registerProcessor('capture', Capture);
