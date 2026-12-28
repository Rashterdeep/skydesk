// Gapless 24kHz PCM16 Web Audio playback queue with instant barge-in interrupt().
(function attachAudioPlayer(globalScope) {
  class LiveAudioPlayer {
    constructor(sampleRate = 24000) {
      this.sampleRate = sampleRate;
      this.ctx = null;
      this.nextTime = 0;
      this.activeSources = new Set();
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx({ sampleRate: this.sampleRate });
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    enqueueBase64(base64Pcm) {
      if (!base64Pcm) return;
      const ctx = this.ensureContext();
      const binary = atob(base64Pcm);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
      const view = new DataView(bytes.buffer);
      const samples = Math.floor(len / 2);
      if (samples <= 0) return;

      const audioBuffer = ctx.createBuffer(1, samples, this.sampleRate);
      const ch = audioBuffer.getChannelData(0);
      for (let i = 0; i < samples; i++) {
        ch[i] = view.getInt16(i * 2, true) / 32768;
      }

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(ctx.destination);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.02, this.nextTime);
      this.nextTime = startAt + audioBuffer.duration;
      this.activeSources.add(src);
      src.onended = () => this.activeSources.delete(src);
      src.start(startAt);
    }

    interrupt() {
      for (const src of this.activeSources) {
        try {
          src.stop();
        } catch {
          // Already stopped.
        }
      }
      this.activeSources.clear();
      if (this.ctx) this.nextTime = this.ctx.currentTime;
    }

    close() {
      this.interrupt();
      if (this.ctx) {
        this.ctx.close().catch(() => {});
        this.ctx = null;
      }
    }
  }

  globalScope.LiveAudioPlayer = LiveAudioPlayer;
})(window);
