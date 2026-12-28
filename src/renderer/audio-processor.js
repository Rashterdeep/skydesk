// AudioWorkletProcessor that downsamples microphone Float32 input to 16kHz Int16 PCM chunks.
class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.sampleCount = 0;
    this.chunkSamples = 1600; // 100ms at 16kHz
    this.ratio = sampleRate / this.targetRate;
    this.readPos = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || !input[0].length) return true;
    const channel = input[0];

    let sumSq = 0;
    let readCount = 0;
    while (this.readPos < channel.length) {
      const idx = Math.floor(this.readPos);
      const s = Math.max(-1, Math.min(1, channel[idx]));
      sumSq += s * s;
      readCount++;
      const int16 = s < 0 ? s * 0x8000 : s * 0x7fff;
      this.buffer.push(int16);
      this.sampleCount++;
      this.readPos += this.ratio;
    }
    this.readPos -= channel.length;

    if (this.sampleCount >= this.chunkSamples) {
      const out = new Int16Array(this.sampleCount);
      for (let i = 0; i < this.sampleCount; i++) out[i] = this.buffer[i];
      const rms = Math.sqrt(sumSq / Math.max(1, readCount));
      this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
      this.buffer = [];
      this.sampleCount = 0;
    }
    return true;
  }
}

registerProcessor("pcm-16k-processor", Pcm16kProcessor);
