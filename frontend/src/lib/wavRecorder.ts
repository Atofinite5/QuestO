/**
 * Microphone → 16 kHz mono 16-bit WAV, for Whisper.
 *
 * Same approach as the Swades AI Hackathon recorder: an AudioWorklet copies raw PCM off the audio thread in
 * ~85 ms batches (no lossy Opus/WebM step). On stop, the browser's OfflineAudioContext resamples to 16 kHz with
 * proper anti-aliasing, and the samples are written as WAV. Whisper works at 16 kHz, so nothing is lost and the
 * upload is about a third of the 48 kHz size (≈ 1.9 MB per minute).
 */

const TARGET_RATE = 16_000;

const WORKLET_SOURCE = `
class QuestoRecorder extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      this.buf.push(ch.slice());
      this.n += ch.length;
      if (this.n >= 4096) {
        const out = new Float32Array(this.n);
        let o = 0;
        for (const f of this.buf) { out.set(f, o); o += f.length; }
        this.buf = []; this.n = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('questo-recorder', QuestoRecorder);
`;

export function canRecordWav(): boolean {
  return typeof window !== 'undefined' && typeof AudioWorkletNode !== 'undefined' && typeof OfflineAudioContext !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function resample(pcm: Float32Array, fromRate: number): Promise<Float32Array> {
  if (fromRate === TARGET_RATE || pcm.length === 0) return pcm;
  const frames = Math.max(1, Math.ceil((pcm.length * TARGET_RATE) / fromRate));
  const ctx = new OfflineAudioContext(1, frames, TARGET_RATE);
  const src = ctx.createBuffer(1, pcm.length, fromRate);
  src.getChannelData(0).set(pcm);
  const node = ctx.createBufferSource();
  node.buffer = src;
  node.connect(ctx.destination);
  node.start();
  return (await ctx.startRendering()).getChannelData(0).slice();
}

export interface WavRecording {
  blob: Blob;
  seconds: number;
}

export interface WavRecorder {
  stop: () => Promise<WavRecording>;
  cancel: () => void;
  /** Live input level 0–1, for a meter. */
  level: () => number;
}

export async function startWavRecorder(): Promise<WavRecorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'questo-recorder');
  const mute = ctx.createGain();
  mute.gain.value = 0;
  const parts: Float32Array[] = [];
  let count = 0;
  let lastLevel = 0;
  node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
    parts.push(ev.data);
    count += ev.data.length;
    let peak = 0;
    for (let i = 0; i < ev.data.length; i += 16) peak = Math.max(peak, Math.abs(ev.data[i]));
    lastLevel = peak;
  };
  source.connect(node);
  node.connect(mute).connect(ctx.destination);
  if (ctx.state === 'suspended') await ctx.resume();

  const release = () => {
    try { source.disconnect(); node.disconnect(); } catch { /* already disconnected */ }
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => undefined);
  };

  return {
    level: () => lastLevel,
    cancel: release,
    stop: async () => {
      const rate = ctx.sampleRate;
      release();
      const pcm = new Float32Array(count);
      let o = 0;
      for (const p of parts) { pcm.set(p, o); o += p.length; }
      const at16k = await resample(pcm, rate);
      return { blob: encodeWav(at16k, TARGET_RATE), seconds: at16k.length / TARGET_RATE };
    },
  };
}
