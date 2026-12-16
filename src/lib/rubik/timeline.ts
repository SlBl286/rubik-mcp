import { getCameraDirection, slerpCameraDirection } from "./camera";
import { parseMoves } from "./parser";
import { resolveSpotlightForPhase } from "./spotlight";
import { applyMove, applyMoves, createSolvedCubeState } from "./state";
import type {
  CameraAngle,
  CameraCut,
  CubeState,
  CustomCameraConfig,
  EasingType,
  ParsedMove,
  PauseBeforeSpec,
  PhaseInput,
  PlannedPhase,
  ResolvedSpotlight,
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

function lookupPauseSpec(
  spec: PauseBeforeSpec | undefined,
  index: number,
  moveNotation: string
): number {
  if (!spec) return 0;
  if (Array.isArray(spec)) {
    const val = spec[index];
    return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0;
  }
  // Check exact index key first (e.g. "0", "2"), then exact move notation (e.g. "U", "R'")
  const byIdx = spec[String(index)];
  if (typeof byIdx === "number" && Number.isFinite(byIdx) && byIdx > 0) {
    return byIdx;
  }
  const byMove = spec[moveNotation];
  if (typeof byMove === "number" && Number.isFinite(byMove) && byMove > 0) {
    return byMove;
  }
  return 0;
}

function resolvePauseBeforeMove(
  globalMoveIdx: number,
  phaseMoveIdx: number,
  moveNotation: string,
  config: TimelineConfig,
  phase?: {
    pauseBefore?: PauseBeforeSpec;
    holdBefore?: Record<string, number>;
  }
): number {
  // Phase-level pauseBefore/holdBefore takes precedence if non-zero, otherwise global
  const phasePause =
    lookupPauseSpec(phase?.pauseBefore, phaseMoveIdx, moveNotation) ||
    lookupPauseSpec(phase?.holdBefore, phaseMoveIdx, moveNotation);
  if (phasePause > 0) return Math.round(phasePause);

  const globalPause =
    lookupPauseSpec(config.pauseBefore, globalMoveIdx, moveNotation) ||
    lookupPauseSpec(config.holdBefore, globalMoveIdx, moveNotation);
  return globalPause > 0 ? Math.round(globalPause) : 0;
}

function cameraSignature(
  angle: CameraAngle,
  custom?: CustomCameraConfig
): string {
  if (!custom) return angle;
  return `${angle}|${custom.azimuthDeg ?? ""}|${custom.elevationDeg ?? ""}|${custom.distance ?? ""}|${custom.rollDeg ?? ""}|${custom.fov ?? ""}|${custom.lookAtY ?? ""}`;
}

function lerpOptional(
  a: number | undefined,
  b: number | undefined,
  s: number
): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) return b;
  if (b === undefined) return a;
  return a + (b - a) * s;
}

export function buildTimelinePlan(config: TimelineConfig): TimelinePlan {
  const easing: EasingType = config.easing ?? "cubic-out";
  const defaultCameraAngle: CameraAngle =
    config.cameraAngle ?? "front-top-right";
  const defaultCamera: CustomCameraConfig | undefined = config.camera;
  const defaultSpotlight: SpotlightMode = config.spotlight ?? "none";
  const dimOpacity = config.dimOpacity;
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
        ? [
            {
              label: "SOLVE",
              moves: config.moves,
              cameraAngle: defaultCameraAngle,
              camera: defaultCamera,
            },
          ]
        : [];

  const parsedSolvePhases: Array<{
    label: string;
    cameraAngle: CameraAngle;
    camera?: CustomCameraConfig;
    spotlight: ResolvedSpotlight;
    moves: ParsedMove[];
    pauseBefore?: PauseBeforeSpec;
    holdBefore?: Record<string, number>;
  }> = solvePhaseInputs
    .map((p) => {
      const label = p.label.trim() || "SOLVE";
      return {
        label,
        cameraAngle: p.cameraAngle ?? defaultCameraAngle,
        camera: p.camera ?? defaultCamera,
        spotlight: resolveSpotlightForPhase(
          p.spotlight ?? defaultSpotlight,
          label,
          "SOLVE",
          dimOpacity
        ),
        moves: parseMoves(p.moves),
        pauseBefore: p.pauseBefore,
        holdBefore: p.holdBefore,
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
      "IDLE",
      dimOpacity
    );
    segments.push({
      kind: "idle",
      phaseKind: "IDLE",
      phaseLabel: label,
      phaseIndex: 0,
      cameraAngle: defaultCameraAngle,
      camera: defaultCamera,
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
      camera: defaultCamera,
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
      defaultCamera,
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
      "SCRAMBLE",
      dimOpacity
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
        camera: defaultCamera,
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
          camera: defaultCamera,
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
      camera: defaultCamera,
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
    const inspCamera =
      parsedSolvePhases.length > 0
        ? parsedSolvePhases[0].camera
        : defaultCamera;
    const inspSpotlight =
      parsedSolvePhases.length > 0
        ? parsedSolvePhases[0].spotlight
        : resolveSpotlightForPhase(
            defaultSpotlight,
            "INSPECTION",
            "INSPECTION",
            dimOpacity
          );
    segments.push({
      kind: "inspection",
      phaseKind: "INSPECTION",
      phaseLabel: "INSPECTION",
      phaseIndex: inspPhaseIndex,
      cameraAngle: inspAngle,
      camera: inspCamera,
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
      camera: inspCamera,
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
      const globalMoveIdx = globalSolveStep; // 0-based before incrementing
      globalSolveStep += 1;

      // Optional per-move pause BEFORE this move (pauseBefore / holdBefore)
      const extraPauseBefore = resolvePauseBeforeMove(
        globalMoveIdx,
        mIdx,
        move.normalized,
        config,
        phase
      );
      if (extraPauseBefore > 0) {
        segments.push({
          kind: "pause",
          phaseKind: "SOLVE",
          phaseLabel: phase.label,
          phaseIndex,
          cameraAngle: phase.cameraAngle,
          camera: phase.camera,
          spotlight: phase.spotlight,
          startMs: cursorMs,
          endMs: cursorMs + extraPauseBefore,
          stateBefore: currentState,
          upcomingMove: move,
          stepIndex: Math.max(0, globalSolveStep - 1),
          totalSteps: totalSolveMoves,
          phaseMoveIndex: -1,
          completedMovesInPhase: mIdx,
          phaseMoves: phaseMoveStrings,
        });
        cursorMs += extraPauseBefore;
      }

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
        camera: phase.camera,
        spotlight: phase.spotlight,
        startMs: cursorMs,
        endMs: cursorMs + moveDur,
        stateBefore: currentState,
        move,
        pauseBeforeMs: extraPauseBefore > 0 ? extraPauseBefore : undefined,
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
          camera: phase.camera,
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
      camera: phase.camera,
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
        camera: nextPhase.camera,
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
          : resolveSpotlightForPhase(
              defaultSpotlight,
              "DONE",
              "DONE",
              dimOpacity
            );
    segments.push({
      kind: "done",
      phaseKind: "DONE",
      phaseLabel: "DONE",
      phaseIndex: donePhaseIndex,
      cameraAngle: defaultCameraAngle,
      camera: defaultCamera,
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
      camera: defaultCamera,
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
    defaultCamera,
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
 * Resolve active camera angle, smoothly interpolated direction vector, and continuous camera params at timeMs.
 * Supports preset angles, continuous spherical camera configs, per-phase transitions, and timestamp cameraCuts.
 */
function resolveCameraAtTime(
  plan: TimelinePlan,
  timeMs: number
): {
  cameraAngle: CameraAngle;
  cameraDir: Vec3;
  cameraRollDeg: number;
  cameraDistance?: number;
  cameraFov?: number;
  cameraLookAtY?: number;
} {
  const events: Array<{
    startMs: number;
    angle: CameraAngle;
    custom?: CustomCameraConfig;
    sig: string;
    transitionMs: number;
  }> = [];

  // 1. Add phase camera changes
  let lastSig: string | null = null;
  for (const seg of plan.segments) {
    const sig = cameraSignature(seg.cameraAngle, seg.camera);
    if (sig !== lastSig) {
      events.push({
        startMs: seg.startMs,
        angle: seg.cameraAngle,
        custom: seg.camera,
        sig,
        transitionMs: plan.cameraTransitionMs,
      });
      lastSig = sig;
    }
  }

  // 2. If explicit cameraCuts exist, they override from their startMs onward
  if (plan.cameraCuts.length > 0) {
    const firstCutMs = plan.cameraCuts[0].startMs;
    const beforeCuts = events.filter((e) => e.startMs < firstCutMs);
    events.length = 0;
    events.push(...beforeCuts);
    for (const cut of plan.cameraCuts) {
      const cutAngle = cut.cameraAngle ?? plan.defaultCameraAngle;
      const cutCustom = cut.camera ?? (cut.cameraAngle ? undefined : plan.defaultCamera);
      events.push({
        startMs: cut.startMs,
        angle: cutAngle,
        custom: cutCustom,
        sig: cameraSignature(cutAngle, cutCustom),
        transitionMs: cut.transitionMs ?? plan.cameraTransitionMs,
      });
    }
    events.sort((a, b) => a.startMs - b.startMs);
  }

  if (events.length === 0) {
    return {
      cameraAngle: plan.defaultCameraAngle,
      cameraDir: getCameraDirection(plan.defaultCameraAngle, plan.defaultCamera),
      cameraRollDeg: plan.defaultCamera?.rollDeg ?? 0,
      cameraDistance: plan.defaultCamera?.distance,
      cameraFov: plan.defaultCamera?.fov,
      cameraLookAtY: plan.defaultCamera?.lookAtY,
    };
  }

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
    prev.sig !== current.sig &&
    current.transitionMs > 0 &&
    timeMs < current.startMs + current.transitionMs
  ) {
    const progress = (timeMs - current.startMs) / current.transitionMs;
    const t = Math.max(0, Math.min(1, progress));
    const s = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const prevRoll = prev.custom?.rollDeg ?? 0;
    const currRoll = current.custom?.rollDeg ?? 0;

    return {
      cameraAngle: current.angle,
      cameraDir: slerpCameraDirection(
        getCameraDirection(prev.angle, prev.custom),
        getCameraDirection(current.angle, current.custom),
        progress
      ),
      cameraRollDeg: prevRoll + (currRoll - prevRoll) * s,
      cameraDistance: lerpOptional(
        prev.custom?.distance,
        current.custom?.distance,
        s
      ),
      cameraFov: lerpOptional(prev.custom?.fov, current.custom?.fov, s),
      cameraLookAtY: lerpOptional(
        prev.custom?.lookAtY,
        current.custom?.lookAtY,
        s
      ),
    };
  }

  return {
    cameraAngle: current.angle,
    cameraDir: getCameraDirection(current.angle, current.custom),
    cameraRollDeg: current.custom?.rollDeg ?? 0,
    cameraDistance: current.custom?.distance,
    cameraFov: current.custom?.fov,
    cameraLookAtY: current.custom?.lookAtY,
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

  const cam = resolveCameraAtTime(plan, timeMs);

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
      cameraAngle: cam.cameraAngle,
      cameraDir: cam.cameraDir,
      cameraRollDeg: cam.cameraRollDeg,
      cameraDistance: cam.cameraDistance,
      cameraFov: cam.cameraFov,
      cameraLookAtY: cam.cameraLookAtY,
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
      upcomingMove: null,
      upcomingMoveProgress: 0,
    };
  }

  const upcomingMoveProgress = seg.upcomingMove
    ? Math.max(
        0,
        Math.min(1, (timeMs - seg.startMs) / Math.max(1, seg.endMs - seg.startMs))
      )
    : 0;

  return {
    timeMs,
    phaseKind: seg.phaseKind,
    phaseLabel: seg.phaseLabel,
    phaseProgress,
    cameraAngle: cam.cameraAngle,
    cameraDir: cam.cameraDir,
    cameraRollDeg: cam.cameraRollDeg,
    cameraDistance: cam.cameraDistance,
    cameraFov: cam.cameraFov,
    cameraLookAtY: cam.cameraLookAtY,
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
    upcomingMove: seg.upcomingMove ?? null,
    upcomingMoveProgress,
  };
}
