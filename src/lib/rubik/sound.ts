"use client";

import type { ParsedMove } from "./types";

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function triggerSingleClick(
  ctx: AudioContext,
  when: number,
  pitchFactor: number,
  gainScale = 1
): void {
  // 1. Short crisp plastic click (band-pass filtered noise burst)
  const duration = 0.042;
  const sampleCount = Math.floor(ctx.sampleRate * duration);
  const noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const env = Math.pow(1 - t, 3.2);
    data[i] = (Math.random() * 2 - 1) * env;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.frequency.setValueAtTime(2400 * pitchFactor, when);
  bandpass.Q.setValueAtTime(2.2, when);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.42 * gainScale, when);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, when + duration);

  noise.connect(bandpass);
  bandpass.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(when);

  // 2. Subtle hollow plastic body "thock"
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(420 * pitchFactor, when);
  osc.frequency.exponentialRampToValueAtTime(160 * pitchFactor, when + 0.038);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.22 * gainScale, when);
  oscGain.gain.exponentialRampToValueAtTime(0.001, when + 0.04);

  osc.connect(oscGain);
  oscGain.connect(ctx.destination);
  osc.start(when);
  osc.stop(when + 0.045);
}

/**
 * Play a synthesized speedcube click sound for a move in the browser preview.
 */
export function playMoveSound(move: ParsedMove, moveDurationMs = 180): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const axisPitch =
    move.axis === "x" ? 1.04 : move.axis === "y" ? 0.96 : 1.0;
  const variation = 0.97 + ((move.tokenIndex * 17) % 7) * 0.01;
  const pitch = axisPitch * variation;

  const now = ctx.currentTime + 0.005;
  triggerSingleClick(ctx, now, pitch, 0.9);

  // Double-turn (e.g. R2, U2): quick second click halfway through
  if (Math.abs(move.quarterTurns) === 2) {
    const secondDelay = Math.max(0.045, Math.min(0.16, (moveDurationMs * 0.44) / 1000));
    triggerSingleClick(ctx, now + secondDelay, pitch * 1.06, 0.85);
  }
}
