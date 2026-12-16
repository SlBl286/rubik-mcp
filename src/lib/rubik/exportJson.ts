import type { MoveBase, MoveModifier, RenderJobConfig, TimelinePlan } from "./types";

export type MoveDirection = "cw" | "ccw" | "double";

export interface ExportedMoveEntry {
  index: number;
  stepIndex: number;
  totalSteps: number;
  phaseIndex: number;
  phaseLabel: string;
  phaseKind: string;
  move: string;
  raw: string;
  /** Parsed move base (e.g. "R", "U", "r", "M", "x"). */
  base: MoveBase;
  /** Primary face or rotation axis ("U"|"D"|"F"|"B"|"R"|"L"|"M"|"E"|"S"|"x"|"y"|"z"). */
  face: string;
  /** Turn direction: "cw" (clockwise), "ccw" (counter-clockwise / prime), or "double" (180 deg). */
  direction: MoveDirection;
  /** Number of 90-degree turns (1 or 2). */
  turns: 1 | 2;
  /** True for wide 2-layer moves (u, d, l, r, f, b / Uw, Rw, ...). */
  isWide: boolean;
  /** True for middle slice moves (M, E, S). */
  isSlice: boolean;
  /** True for whole-cube rotations (x, y, z). */
  isRotation: boolean;
  axis: string;
  layers: number[];
  quarterTurns: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  /** Extra pauseBeforeMs hold inserted immediately before this move (if any). */
  pauseBeforeMs?: number;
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
    draft?: boolean;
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
    camera?: RenderJobConfig["camera"];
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

function getMoveFace(base: MoveBase): string {
  if (base === "x" || base === "y" || base === "z") return base;
  return base.toUpperCase();
}

function getMoveDirection(modifier: MoveModifier): MoveDirection {
  if (modifier === "2" || modifier === "2'") return "double";
  if (modifier === "'") return "ccw";
  return "cw";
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
    const base = seg.move.base;
    const isWide = "udlrfb".includes(base);
    const isSlice = base === "M" || base === "E" || base === "S";
    const isRotation = base === "x" || base === "y" || base === "z";
    const turns: 1 | 2 = Math.abs(seg.move.quarterTurns) === 2 ? 2 : 1;

    moves.push({
      index: moveCounter++,
      stepIndex: seg.stepIndex,
      totalSteps: seg.totalSteps,
      phaseIndex: seg.phaseIndex,
      phaseLabel: seg.phaseLabel,
      phaseKind: seg.phaseKind,
      move: seg.move.normalized,
      raw: seg.move.raw,
      base,
      face: getMoveFace(base),
      direction: getMoveDirection(seg.move.modifier),
      turns,
      isWide,
      isSlice,
      isRotation,
      axis: seg.move.axis,
      layers: [...seg.move.layers],
      quarterTurns: seg.move.quarterTurns,
      startMs: seg.startMs,
      endMs: seg.endMs,
      durationMs: seg.endMs - seg.startMs,
      ...(seg.pauseBeforeMs ? { pauseBeforeMs: seg.pauseBeforeMs } : {}),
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
      ...(config.draft ? { draft: true } : {}),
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
      ...(config.camera ? { camera: config.camera } : {}),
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
