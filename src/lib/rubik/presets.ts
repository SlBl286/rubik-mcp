import type { RenderJobConfig, RubikPreset } from "./types";

export const RUBIK_PRESETS: RubikPreset[] = [
  {
    id: "shorts_speedsolve",
    name: "Shorts Speedsolve (9:16)",
    description:
      "Vertical 1080x1920 fast-paced speedcubing Shorts style with Stackmat timer, phase badge, and live move tape.",
    width: 1080,
    height: 1920,
    fps: 60,
    format: "mp4",
    turnDurationMs: 145,
    pauseBetweenMovesMs: 15,
    pauseBetweenPhasesMs: 180,
    inspectionMs: 700,
    doneHoldMs: 2400,
    easing: "cubic-out",
    showPhaseBadge: true,
    showMoveTape: true,
    showTimer: true,
    transparentBackground: false,
  },
  {
    id: "shorts_tutorial",
    name: "Shorts Tutorial (9:16)",
    description:
      "Vertical 1080x1920 slower, easy-to-follow algorithm tutorial with smooth quart-in-out easing and highlighted moves.",
    width: 1080,
    height: 1920,
    fps: 60,
    format: "mp4",
    turnDurationMs: 360,
    pauseBetweenMovesMs: 80,
    pauseBetweenPhasesMs: 420,
    inspectionMs: 1000,
    doneHoldMs: 2600,
    easing: "quart-in-out",
    showPhaseBadge: true,
    showMoveTape: true,
    showTimer: true,
    transparentBackground: false,
  },
  {
    id: "landscape_overlay",
    name: "Landscape Overlay (16:9)",
    description:
      "Widescreen 1920x1080 compact transparent WebM overlay designed to drop directly onto video editor timelines.",
    width: 1920,
    height: 1080,
    fps: 60,
    format: "webm",
    turnDurationMs: 220,
    pauseBetweenMovesMs: 35,
    pauseBetweenPhasesMs: 260,
    inspectionMs: 600,
    doneHoldMs: 2200,
    easing: "cubic-out",
    showPhaseBadge: true,
    showMoveTape: true,
    showTimer: false,
    transparentBackground: true,
  },
];

export const DEFAULT_PRESET_ID = "shorts_speedsolve";

export function getPresetById(id?: string): RubikPreset | undefined {
  if (!id) return undefined;
  return RUBIK_PRESETS.find((p) => p.id === id);
}

export function resolveRenderConfig(
  partial: Partial<RenderJobConfig>
): RenderJobConfig {
  const preset =
    getPresetById(partial.preset) ??
    getPresetById(DEFAULT_PRESET_ID) ??
    RUBIK_PRESETS[0];

  const transparentBackground =
    partial.transparentBackground ?? preset.transparentBackground;

  const requestedFormat = partial.format ?? (transparentBackground ? "webm" : preset.format);
  // Transparent video requires WebM (VP9 alpha)
  const format: "mp4" | "webm" =
    transparentBackground && requestedFormat === "mp4"
      ? "webm"
      : requestedFormat;

  return {
    setupMoves: partial.setupMoves,
    animateScramble: partial.animateScramble ?? false,
    scrambleTurnDurationMs: partial.scrambleTurnDurationMs,
    moves: partial.moves,
    phases: partial.phases,
    idleDurationMs: partial.idleDurationMs,
    idleLabel: partial.idleLabel,
    preset: preset.id,
    turnDurationMs: partial.turnDurationMs ?? preset.turnDurationMs,
    pauseBetweenMovesMs:
      partial.pauseBetweenMovesMs ?? preset.pauseBetweenMovesMs,
    pauseBetweenPhasesMs:
      partial.pauseBetweenPhasesMs ?? preset.pauseBetweenPhasesMs,
    inspectionMs: partial.inspectionMs ?? preset.inspectionMs,
    doneHoldMs: partial.doneHoldMs ?? preset.doneHoldMs,
    easing: partial.easing ?? preset.easing,
    fps: partial.fps ?? preset.fps,
    width: partial.width ?? preset.width,
    height: partial.height ?? preset.height,
    zoom: Math.max(0.4, Math.min(2.5, partial.zoom ?? preset.zoom ?? 1)),
    cameraAngle: partial.cameraAngle ?? "front-top-right",
    cameraCuts: partial.cameraCuts,
    cameraTransitionMs: Math.max(0, partial.cameraTransitionMs ?? 320),
    spotlight: partial.spotlight ?? "none",
    idleMotion: partial.idleMotion ?? true,
    showcaseOnDone: partial.showcaseOnDone ?? true,
    turnShake: partial.turnShake ?? true,
    enableSound: partial.enableSound ?? true,
    format,
    transparentBackground,
    showPhaseBadge: partial.showPhaseBadge ?? preset.showPhaseBadge,
    showMoveTape: partial.showMoveTape ?? preset.showMoveTape,
    showTimer: partial.showTimer ?? preset.showTimer,
    embedOverlays: partial.embedOverlays ?? true,
    exportMovesJson: partial.exportMovesJson ?? false,
    outputName: partial.outputName,
  };
}
