import fs from "node:fs";
import type { TimelinePlan } from "@/lib/rubik";

const SAMPLE_RATE = 44100;

/** Deterministic PRNG (Mulberry32) so synthesized clicks are identical every render. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mix a single crisp speedcube click/clack into a mono float buffer at startSample.
 */
function mixCubeClick(
  buffer: Float32Array,
  startSample: number,
  pitchFactor: number,
  seed: number,
  gainScale = 1
): void {
  const durationSec = 0.052;
  const len = Math.floor(SAMPLE_RATE * durationSec);
  const rand = mulberry32(seed);

  // Simple 2-pole resonant bandpass filter state for plastic click noise
  const fc = Math.min(8000, 2400 * pitchFactor);
  const q = 2.4;
  const w0 = (2 * Math.PI * fc) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * q);
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * Math.cos(w0);
  const a2 = 1 - alpha;

  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startSample + i;
    if (idx < 0 || idx >= buffer.length) continue;

    const t = i / len;
    const rawNoise = (rand() * 2 - 1) * Math.pow(1 - t, 3.0);
    const filtered =
      (b0 * rawNoise + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = rawNoise;
    y2 = y1;
    y1 = filtered;

    // Resonant plastic body "thock" sweeping down from ~420Hz -> 150Hz
    const freq = (150 + 270 * Math.pow(1 - t, 2.2)) * pitchFactor;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const thock = Math.sin(phase) * Math.pow(1 - t, 3.4) * 0.34;

    // Crisp transient snap at the first 2ms
    const snap = i < 90 ? (1 - i / 90) * filtered * 1.4 : 0;

    buffer[idx] += (filtered * 0.95 + snap + thock) * 0.65 * gainScale;
  }
}

function encodeWavMono16(samples: Float32Array, sampleRate: number): Buffer {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), offset);
    offset += 2;
  }

  return buffer;
}

/**
 * Synthesize a deterministic speedcube sound-effects WAV file matching every move in TimelinePlan.
 * Returns true if at least one move sound was written, false if silent (e.g. idle-only clip).
 */
export function writeTimelineAudioWav(
  plan: TimelinePlan,
  wavPath: string
): boolean {
  const moveSegments = plan.segments.filter(
    (s) => s.kind === "move" && Boolean(s.move)
  );
  if (moveSegments.length === 0) {
    return false;
  }

  const totalSamples = Math.max(
    SAMPLE_RATE,
    Math.ceil(((plan.totalDurationMs + 150) / 1000) * SAMPLE_RATE)
  );
  const samples = new Float32Array(totalSamples);

  for (let i = 0; i < moveSegments.length; i++) {
    const seg = moveSegments[i];
    const move = seg.move!;
    const axisPitch =
      move.axis === "x" ? 1.04 : move.axis === "y" ? 0.96 : 1.0;
    const variation = 0.96 + ((i * 19) % 9) * 0.01;
    const pitch = axisPitch * variation;

    // Slight +12ms offset aligns the mechanical click right as the turn accelerates
    const startSample = Math.round(((seg.startMs + 12) / 1000) * SAMPLE_RATE);
    const isScramble = seg.phaseKind === "SCRAMBLE";
    const gain = isScramble ? 0.72 : 1.0;

    mixCubeClick(samples, startSample, pitch, 1000 + i * 37, gain);

    // 180-degree moves (R2, U2, etc.) get a crisp double-click
    if (Math.abs(move.quarterTurns) === 2) {
      const durMs = Math.max(60, seg.endMs - seg.startMs);
      const secondMs = seg.startMs + Math.round(durMs * 0.45);
      const secondSample = Math.round((secondMs / 1000) * SAMPLE_RATE);
      mixCubeClick(samples, secondSample, pitch * 1.06, 5000 + i * 53, gain * 0.92);
    }
  }

  const wav = encodeWavMono16(samples, SAMPLE_RATE);
  fs.writeFileSync(wavPath, wav);
  return true;
}
