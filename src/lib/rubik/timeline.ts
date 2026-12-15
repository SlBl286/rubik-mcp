import { getCameraDirection, slerpCameraDirection } from "./camera";
import { parseMoves } from "./parser";
import { resolveSpotlightForPhase, type ResolvedSpotlight } from "./spotlight";
import { applyMove, applyMoves, createSolvedCubeState } from "./state";
import type {
  CameraAngle,
  CameraCut,
  CubeState,
  EasingType,
  ParsedMove,
  PhaseInput,
  PlannedPhase,
  SpotlightMode,
  TimelineConfig,
  TimelineFrameState,
  TimelinePlan,
  TimelineSegment,
  Vec3,
} from "./types";

export function applyEasing(t: number, easing: EasingType): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (easing) {
    case "linear":
      return clamped;
    case "cubic-out":
      return 1 - Math.pow(1 - clamped, 3);
    case "quart-in-out":
      return clamped < 0.5
        ? 8 * Math.pow(clamped, 4)
        : 1 - Math.pow(-2 * clamped + 2, 4) / 2;
  }
}

export function buildTimelinePlan(config: TimelineConfig): TimelinePlan {
  const easing: EasingType = config.easing ?? "cubic-out";
  const defaultCameraAngle: CameraAngle =
    config.cameraAngle ?? "front-top-right";
  const defaultSpotlight: SpotlightMode = config.spotlight ?? "none";
  const cameraTransitionMs = Math.max(0, config.cameraTransitionMs ?? 320);
  const cameraCuts: CameraCut[] = [...(config.cameraCuts ?? [])]
    .filter((c) => Number.isFinite(c.startMs) && c.startMs >= 0)
    .sort((a, b) => a.startMs - b.startMs);

  const turnDurationMs = Math.max(30, config.turnDurationMs ?? 220);
  const pauseBetweenMovesMs = Math.max(0, config.pauseBetweenMovesMs ?? 30);
  const pauseBetweenPhasesMs = Math.max(0, config.pauseBetweenPhasesMs ?? 260);
  const inspectionMs = Math.max(0, config.inspectionMs ?? 800);
  const doneHoldMs = Math.max(0, config.doneHoldMs ?? 1500);
  const animateScramble = Boolean(config.animateScramble);
  const scrambleTurnDurationMs = Math.max(
    30,
    config.scrambleTurnDurationMs ??
      Math.min(110, Math.round(turnDurationMs * 0.55))
  );

  const setupParsed = config.setupMoves ? parseMoves(config.setupMoves) : [];

  const solvePhaseInputs: PhaseInput[] =
    config.phases && config.phases.length > 0
      ? config.phases
      : config.moves && config.moves.trim().length > 0
        ? [{ label: "SOLVE", moves: config.moves, cameraAngle: defaultCameraAngle }]
        : [];

  const parsedSolvePhases: Array<{
    label: string;
    cameraAngle: CameraAngle;
    spotlight: ResolvedSpotlight;
    moves: ParsedMove[];
  }> = solvePhaseInputs
    .map((p) => {
      const label = p.label.trim() || "SOLVE";
      return {
        label,
        cameraAngle: p.cameraAngle ?? defaultCameraAngle,
        spotlight: resolveSpotlightForPhase(
          p.spotlight ?? defaultSpotlight,
          label,
          "SOLVE"
        ),
        moves: parseMoves(p.moves),
      };
    })
    .filter((p) => p.moves.length > 0);

  const totalSolveMoves = parsedSolvePhases.reduce(
    (sum, p) => sum + p.moves.length,
    0
  );
  const totalScrambleMoves = animateScramble ? setupParsed.length : 0;

  let currentState: CubeState = createSolvedCubeState();
  if (setupParsed.length > 0 && !animateScramble) {
    currentState = applyMoves(currentState, setupParsed);
  }

  const initialState = currentState;
  const segments: TimelineSegment[] = [];
  const phases: PlannedPhase[] = [];

  // Standalone IDLE clip mode when idleDurationMs > 0 and no solve/animated scramble moves
  if (
    config.idleDurationMs &&
    config.idleDurationMs > 0 &&
    totalSolveMoves === 0 &&
    !animateScramble
  ) {
    const dur = Math.max(200, config.idleDurationMs);
    const label = config.idleLabel?.trim() || "IDLE";
    const idleSpotlight = resolveSpotlightForPhase(
      defaultSpotlight,
      label,
      "IDLE"
    );
    segments.push({
      kind: "idle",
      phaseKind: "IDLE",
      phaseLabel: label,
      phaseIndex: 0,
      cameraAngle: defaultCameraAngle,
      spotlight: idleSpotlight,
      startMs: 0,
      endMs: dur,
      stateBefore: currentState,
      stepIndex: 0,
      totalSteps: 0,
      phaseMoveIndex: -1,
      completedMovesInPhase: 0,
      phaseMoves: [],
    });
    phases.push({
      label,
      kind: "IDLE",
      cameraAngle: defaultCameraAngle,
      spotlight: idleSpotlight,
      moves: [],
      startMs: 0,
      endMs: dur,
    });
    return {
      initialState,
      finalState: currentState,
      easing,
      defaultCameraAngle,
      cameraTransitionMs,
      cameraCuts,
      phases,
      segments,
      totalSolveMoves: 0,
      totalScrambleMoves: 0,
      solveStartMs: 0,
      solveEndMs: 0,
      totalDurationMs: dur,
    };
  }

  let cursorMs = 0;

  // 1. Optional animated SCRAMBLE phase
  if (animateScramble && setupParsed.length > 0) {
    const scrambleStartMs = cursorMs;
    const phaseMoveStrings = setupParsed.map((m) => m.normalized);
    const scramblePhaseIndex = phases.length;
    const scrambleSpotlight = resolveSpotlightForPhase(
      defaultSpotlight,
      "SCRAMBLE",
      "SCRAMBLE"
    );

    for (let i = 0; i < setupParsed.length; i++) {
      const move = setupParsed[i];
      const dur =
        Math.abs(move.quarterTurns) === 2
          ? Math.round(scrambleTurnDurationMs * 1.2)
          : scrambleTurnDurationMs;

      segments.push({
        kind: "move",
        phaseKind: "SCRAMBLE",
        phaseLabel: "SCRAMBLE",
        phaseIndex: scramblePhaseIndex,
        cameraAngle: defaultCameraAngle,
        spotlight: scrambleSpotlight,
        startMs: cursorMs,
        endMs: cursorMs + dur,
        stateBefore: currentState,
        move,
        stepIndex: i + 1,
        totalSteps: setupParsed.length,
        phaseMoveIndex: i,
        completedMovesInPhase: i,
        phaseMoves: phaseMoveStrings,
      });

      cursorMs += dur;
      currentState = applyMove(currentState, move);

      if (i < setupParsed.length - 1 && pauseBetweenMovesMs > 0) {
        const scramblePause = Math.min(pauseBetweenMovesMs, 25);
        segments.push({
          kind: "pause",
          phaseKind: "SCRAMBLE",
          phaseLabel: "SCRAMBLE",
          phaseIndex: scramblePhaseIndex,
          cameraAngle: defaultCameraAngle,
          spotlight: scrambleSpotlight,
          startMs: cursorMs,
          endMs: cursorMs + scramblePause,
          stateBefore: currentState,
          stepIndex: i + 1,
          totalSteps: setupParsed.length,
          phaseMoveIndex: -1,
          completedMovesInPhase: i + 1,
          phaseMoves: phaseMoveStrings,
        });
        cursorMs += scramblePause;
      }
    }

    phases.push({
      label: "SCRAMBLE",
      kind: "SCRAMBLE",
      cameraAngle: defaultCameraAngle,
      spotlight: scrambleSpotlight,
      moves: setupParsed,
      startMs: scrambleStartMs,
      endMs: cursorMs,
    });
  }

  // 2. INSPECTION / READY phase
  if (inspectionMs > 0) {
    const inspStart = cursorMs;
    const inspPhaseIndex = phases.length;
    const inspAngle =
      parsedSolvePhases.length > 0
        ? parsedSolvePhases[0].cameraAngle
        : defaultCameraAngle;
    const inspSpotlight =
      parsedSolvePhases.length > 0
        ? parsedSolvePhases[0].spotlight
        : resolveSpotlightForPhase(defaultSpotlight, "INSPECTION", "INSPECTION");
    segments.push({
      kind: "inspection",
      phaseKind: "INSPECTION",
      phaseLabel: "INSPECTION",
      phaseIndex: inspPhaseIndex,
      cameraAngle: inspAngle,
      spotlight: inspSpotlight,
      startMs: cursorMs,
      endMs: cursorMs + inspectionMs,
      stateBefore: currentState,
      stepIndex: 0,
      totalSteps: totalSolveMoves,
      phaseMoveIndex: -1,
      completedMovesInPhase: 0,
      phaseMoves:
        parsedSolvePhases.length > 0
          ? parsedSolvePhases[0].moves.map((m) => m.normalized)
          : [],
    });
    cursorMs += inspectionMs;
    phases.push({
      label: "INSPECTION",
      kind: "INSPECTION",
      cameraAngle: inspAngle,
      spotlight: inspSpotlight,
      moves: [],
      startMs: inspStart,
      endMs: cursorMs,
    });
  }

  // 3. SOLVE phases
  const solveStartMs = cursorMs;
  let globalSolveStep = 0;

  for (let pIdx = 0; pIdx < parsedSolvePhases.length; pIdx++) {
    const phase = parsedSolvePhases[pIdx];
    const phaseStartMs = cursorMs;
    const phaseIndex = phases.length;
    const phaseMoveStrings = phase.moves.map((m) => m.normalized);

    for (let mIdx = 0; mIdx < phase.moves.length; mIdx++) {
      const move = phase.moves[mIdx];
      globalSolveStep += 1;
      const moveDur =
        Math.abs(move.quarterTurns) === 2
          ? Math.round(turnDurationMs * 1.25)
          : turnDurationMs;

      segments.push({
        kind: "move",
        phaseKind: "SOLVE",
        phaseLabel: phase.label,
        phaseIndex,
        cameraAngle: phase.cameraAngle,
        spotlight: phase.spotlight,
        startMs: cursorMs,
        endMs: cursorMs + moveDur,
        stateBefore: currentState,
        move,
        stepIndex: globalSolveStep,
        totalSteps: totalSolveMoves,
        phaseMoveIndex: mIdx,
        completedMovesInPhase: mIdx,
        phaseMoves: phaseMoveStrings,
      });

      cursorMs += moveDur;
      currentState = applyMove(currentState, move);

      if (mIdx < phase.moves.length - 1 && pauseBetweenMovesMs > 0) {
        segments.push({
          kind: "pause",
          phaseKind: "SOLVE",
          phaseLabel: phase.label,
          phaseIndex,
          cameraAngle: phase.cameraAngle,
          spotlight: phase.spotlight,
          startMs: cursorMs,
          endMs: cursorMs + pauseBetweenMovesMs,
          stateBefore: currentState,
          stepIndex: globalSolveStep,
          totalSteps: totalSolveMoves,
          phaseMoveIndex: -1,
          completedMovesInPhase: mIdx + 1,
          phaseMoves: phaseMoveStrings,
        });
        cursorMs += pauseBetweenMovesMs;
      }
    }

    phases.push({
      label: phase.label,
      kind: "SOLVE",
      cameraAngle: phase.cameraAngle,
      spotlight: phase.spotlight,
      moves: phase.moves,
      startMs: phaseStartMs,
      endMs: cursorMs,
    });

    if (pIdx < parsedSolvePhases.length - 1 && pauseBetweenPhasesMs > 0) {
      const nextPhase = parsedSolvePhases[pIdx + 1];
      segments.push({
        kind: "pause",
        phaseKind: "SOLVE",
        phaseLabel: phase.label,
        phaseIndex,
        cameraAngle: nextPhase.cameraAngle,
        spotlight: phase.spotlight,
        startMs: cursorMs,
        endMs: cursorMs + pauseBetweenPhasesMs,
        stateBefore: currentState,
        stepIndex: globalSolveStep,
        totalSteps: totalSolveMoves,
        phaseMoveIndex: -1,
        completedMovesInPhase: phase.moves.length,
        phaseMoves: phaseMoveStrings,
      });
      cursorMs += pauseBetweenPhasesMs;
    }
  }

  const solveEndMs = cursorMs;

  // 4. DONE hold phase
  if (doneHoldMs > 0 || segments.length === 0) {
    const hold = Math.max(doneHoldMs, segments.length === 0 ? 1000 : 0);
    const doneStart = cursorMs;
    const donePhaseIndex = phases.length;
    const doneSpotlight =
      defaultSpotlight === "auto"
        ? "none"
        : parsedSolvePhases.length > 0
          ? parsedSolvePhases[parsedSolvePhases.length - 1].spotlight
          : resolveSpotlightForPhase(defaultSpotlight, "DONE", "DONE");
    segments.push({
      kind: "done",
      phaseKind: "DONE",
      phaseLabel: "DONE",
      phaseIndex: donePhaseIndex,
      cameraAngle: defaultCameraAngle,
      spotlight: doneSpotlight,
      startMs: cursorMs,
      endMs: cursorMs + hold,
      stateBefore: currentState,
      stepIndex: totalSolveMoves,
      totalSteps: totalSolveMoves,
      phaseMoveIndex: -1,
      completedMovesInPhase: 0,
      phaseMoves: [],
    });
    cursorMs += hold;
    phases.push({
      label: "DONE",
      kind: "DONE",
      cameraAngle: defaultCameraAngle,
      spotlight: doneSpotlight,
      moves: [],
      startMs: doneStart,
      endMs: cursorMs,
    });
  }

  return {
    initialState,
    finalState: currentState,
    easing,
    defaultCameraAngle,
    cameraTransitionMs,
    cameraCuts,
    phases,
    segments,
    totalSolveMoves,
    totalScrambleMoves,
    solveStartMs,
    solveEndMs,
    totalDurationMs: cursorMs,
  };
}

/**
 * Resolve active camera angle & smoothly interpolated direction vector at timeMs.
 * Supports both per-phase cameraAngle transitions and explicit timestamp cameraCuts.
 */
function resolveCameraAtTime(
  plan: TimelinePlan,
  timeMs: number
): { cameraAngle: CameraAngle; cameraDir: Vec3 } {
  // Build unified camera timeline keyframes from phase angles + explicit cameraCuts
  const events: Array<{
    startMs: number;
    angle: CameraAngle;
    transitionMs: number;
  }> = [];

  // 1. Add phase angle changes
  let lastAngle: CameraAngle | null = null;
  for (const seg of plan.segments) {
    if (seg.cameraAngle !== lastAngle) {
      events.push({
        startMs: seg.startMs,
        angle: seg.cameraAngle,
        transitionMs: plan.cameraTransitionMs,
      });
      lastAngle = seg.cameraAngle;
    }
  }

  // 2. If explicit cameraCuts exist, they override from their startMs onward
  if (plan.cameraCuts.length > 0) {
    const firstCutMs = plan.cameraCuts[0].startMs;
    const beforeCuts = events.filter((e) => e.startMs < firstCutMs);
    events.length = 0;
    events.push(...beforeCuts);
    for (const cut of plan.cameraCuts) {
      events.push({
        startMs: cut.startMs,
        angle: cut.cameraAngle,
        transitionMs: cut.transitionMs ?? plan.cameraTransitionMs,
      });
    }
    events.sort((a, b) => a.startMs - b.startMs);
  }

  if (events.length === 0) {
    return {
      cameraAngle: plan.defaultCameraAngle,
      cameraDir: getCameraDirection(plan.defaultCameraAngle),
    };
  }

  // Find latest active event at timeMs
  let idx = 0;
  for (let i = 0; i < events.length; i++) {
    if (timeMs >= events[i].startMs) {
      idx = i;
    } else {
      break;
    }
  }

  const current = events[idx];
  const prev = idx > 0 ? events[idx - 1] : null;

  if (
    prev &&
    prev.angle !== current.angle &&
    current.transitionMs > 0 &&
    timeMs < current.startMs + current.transitionMs
  ) {
    const progress = (timeMs - current.startMs) / current.transitionMs;
    return {
      cameraAngle: current.angle,
      cameraDir: slerpCameraDirection(
        getCameraDirection(prev.angle),
        getCameraDirection(current.angle),
        progress
      ),
    };
  }

  return {
    cameraAngle: current.angle,
    cameraDir: getCameraDirection(current.angle),
  };
}

export function evaluateTimeline(
  plan: TimelinePlan,
  rawTimeMs: number
): TimelineFrameState {
  const timeMs = Math.max(0, Math.min(plan.totalDurationMs, rawTimeMs));

  let seg = plan.segments[plan.segments.length - 1];
  for (let i = 0; i < plan.segments.length; i++) {
    const candidate = plan.segments[i];
    if (timeMs < candidate.endMs || i === plan.segments.length - 1) {
      seg = candidate;
      break;
    }
  }

  const solveDuration = Math.max(0, plan.solveEndMs - plan.solveStartMs);
  let timerMs = 0;
  let timerRunning = false;

  if (solveDuration > 0) {
    if (timeMs < plan.solveStartMs) {
      timerMs = 0;
      timerRunning = false;
    } else if (timeMs < plan.solveEndMs) {
      timerMs = timeMs - plan.solveStartMs;
      timerRunning = true;
    } else {
      timerMs = solveDuration;
      timerRunning = false;
    }
  }

  const phase = plan.phases[seg.phaseIndex];
  const phaseDuration = phase ? Math.max(1, phase.endMs - phase.startMs) : 1;
  const phaseProgress = phase
    ? Math.max(0, Math.min(1, (timeMs - phase.startMs) / phaseDuration))
    : 0;

  const { cameraAngle, cameraDir } = resolveCameraAtTime(plan, timeMs);

  if (seg.kind === "move" && seg.move) {
    const duration = Math.max(1, seg.endMs - seg.startMs);
    const progress = Math.max(
      0,
      Math.min(1, (timeMs - seg.startMs) / duration)
    );
    const easedProgress = applyEasing(progress, plan.easing);
    const angleRad = seg.move.quarterTurns * (Math.PI / 2) * easedProgress;

    return {
      timeMs,
      phaseKind: seg.phaseKind,
      phaseLabel: seg.phaseLabel,
      phaseProgress,
      cameraAngle,
      cameraDir,
      spotlight: seg.spotlight,
      timerMs,
      timerRunning,
      stepIndex: seg.stepIndex,
      totalSteps: seg.totalSteps,
      phaseMoves: seg.phaseMoves,
      activeMoveIndexInPhase: seg.phaseMoveIndex,
      completedMovesInPhase: seg.completedMovesInPhase,
      baseState: seg.stateBefore,
      activeMove: {
        move: seg.move,
        progress,
        easedProgress,
        angleRad,
      },
    };
  }

  return {
    timeMs,
    phaseKind: seg.phaseKind,
    phaseLabel: seg.phaseLabel,
    phaseProgress,
    cameraAngle,
    cameraDir,
    spotlight: seg.spotlight,
    timerMs,
    timerRunning,
    stepIndex: seg.stepIndex,
    totalSteps: seg.totalSteps,
    phaseMoves: seg.phaseMoves,
    activeMoveIndexInPhase: -1,
    completedMovesInPhase: seg.completedMovesInPhase,
    baseState: seg.stateBefore,
    activeMove: null,
  };
}
