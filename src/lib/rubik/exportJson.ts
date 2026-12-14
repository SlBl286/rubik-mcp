import type { RenderJobConfig, TimelinePlan } from "./types";

export interface ExportedMoveEntry {
  index: number;
  stepIndex: number;
  totalSteps: number;
  phaseIndex: number;
  phaseLabel: string;
  phaseKind: string;
  move: string;
  raw: string;
  axis: string;
  layers: number[];
  quarterTurns: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  startFrame: number;
  endFrame: number;
  phaseMoveIndex: number;
  completedMovesInPhase: number;
}

export interface ExportedPhaseEntry {
  index: number;
  label: string;
  kind: string;
  cameraAngle: string;
  startMs: number;
  endMs: number;
  startFrame: number;
  endFrame: number;
  moves: string[];
}

export interface MovesTimelineJson {
  schemaVersion: "1.0";
  video: {
    outputPath?: string;
    width: number;
    height: number;
    fps: number;
    format: "mp4" | "webm";
    transparentBackground: boolean;
    embedOverlays: boolean;
    durationMs: number;
    frameCount: number;
    solveStartMs: number;
    solveEndMs: number;
    solveDurationMs: number;
    solveStartFrame: number;
    solveEndFrame: number;
  };
  config: {
    preset?: string;
    setupMoves?: string;
    animateScramble?: boolean;
    cameraAngle: string;
    cameraCuts?: RenderJobConfig["cameraCuts"];
    cameraTransitionMs: number;
    zoom: number;
    idleMotion: boolean;
    showcaseOnDone: boolean;
    idleDurationMs?: number;
  };
  phases: ExportedPhaseEntry[];
  moves: ExportedMoveEntry[];
}

function msToFrame(ms: number, fps: number): number {
  return Math.round((ms / 1000) * fps);
}

export function buildMovesTimelineJson(
  plan: TimelinePlan,
  config: RenderJobConfig,
  meta?: { outputPath?: string; frameCount?: number }
): MovesTimelineJson {
  const fps = config.fps;
  const frameCount =
    meta?.frameCount ??
    Math.max(1, Math.ceil((plan.totalDurationMs / 1000) * fps));

  const phases: ExportedPhaseEntry[] = plan.phases.map((p, idx) => ({
    index: idx,
    label: p.label,
    kind: p.kind,
    cameraAngle: p.cameraAngle,
    startMs: p.startMs,
    endMs: p.endMs,
    startFrame: msToFrame(p.startMs, fps),
    endFrame: msToFrame(p.endMs, fps),
    moves: p.moves.map((m) => m.normalized),
  }));

  const moves: ExportedMoveEntry[] = [];
  let moveCounter = 0;

  for (const seg of plan.segments) {
    if (seg.kind !== "move" || !seg.move) continue;
    moves.push({
      index: moveCounter++,
      stepIndex: seg.stepIndex,
      totalSteps: seg.totalSteps,
      phaseIndex: seg.phaseIndex,
      phaseLabel: seg.phaseLabel,
      phaseKind: seg.phaseKind,
      move: seg.move.normalized,
      raw: seg.move.raw,
      axis: seg.move.axis,
      layers: [...seg.move.layers],
      quarterTurns: seg.move.quarterTurns,
      startMs: seg.startMs,
      endMs: seg.endMs,
      durationMs: seg.endMs - seg.startMs,
      startFrame: msToFrame(seg.startMs, fps),
      endFrame: msToFrame(seg.endMs, fps),
      phaseMoveIndex: seg.phaseMoveIndex,
      completedMovesInPhase: seg.completedMovesInPhase,
    });
  }

  return {
    schemaVersion: "1.0",
    video: {
      outputPath: meta?.outputPath,
      width: config.width,
      height: config.height,
      fps,
      format: config.format,
      transparentBackground: config.transparentBackground,
      embedOverlays: config.embedOverlays,
      durationMs: plan.totalDurationMs,
      frameCount,
      solveStartMs: plan.solveStartMs,
      solveEndMs: plan.solveEndMs,
      solveDurationMs: Math.max(0, plan.solveEndMs - plan.solveStartMs),
      solveStartFrame: msToFrame(plan.solveStartMs, fps),
      solveEndFrame: msToFrame(plan.solveEndMs, fps),
    },
    config: {
      preset: config.preset,
      setupMoves: config.setupMoves,
      animateScramble: config.animateScramble,
      cameraAngle: config.cameraAngle,
      cameraCuts: config.cameraCuts,
      cameraTransitionMs: config.cameraTransitionMs,
      zoom: config.zoom,
      idleMotion: config.idleMotion,
      showcaseOnDone: config.showcaseOnDone,
      idleDurationMs: config.idleDurationMs,
    },
    phases,
    moves,
  };
}
