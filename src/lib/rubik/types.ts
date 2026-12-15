export type FaceKey = "U" | "D" | "F" | "B" | "R" | "L";

export type FaceColor = "W" | "Y" | "G" | "B" | "R" | "O";

export type Axis = "x" | "y" | "z";

export type MoveBase =
  | "U"
  | "D"
  | "L"
  | "R"
  | "F"
  | "B"
  | "u"
  | "d"
  | "l"
  | "r"
  | "f"
  | "b"
  | "M"
  | "E"
  | "S"
  | "x"
  | "y"
  | "z";

export type MoveModifier = "" | "'" | "2" | "2'";

export interface ParsedMove {
  raw: string;
  normalized: string;
  base: MoveBase;
  modifier: MoveModifier;
  axis: Axis;
  layers: number[];
  /** Signed 90-degree steps around the positive axis (right-hand rule). */
  quarterTurns: number;
  tokenIndex: number;
  startOffset: number;
  endOffset: number;
}

export type Vec3 = [number, number, number];

/** Row-major 3x3 integer orthogonal rotation matrix. */
export type Mat3 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export type Quat = [number, number, number, number];

export interface CubieState {
  id: string;
  homePos: Vec3;
  pos: Vec3;
  /** Orientation matrix mapping local cubie axes to world axes. */
  rot: Mat3;
  /** Stickers attached to this cubie in its local (home) frame. */
  stickers: Partial<Record<FaceKey, FaceColor>>;
}

export interface CubeState {
  cubies: CubieState[];
}

export type FaceGrid = [
  [FaceColor, FaceColor, FaceColor],
  [FaceColor, FaceColor, FaceColor],
  [FaceColor, FaceColor, FaceColor],
];

export type CubeFaces = Record<FaceKey, FaceGrid>;

export type EasingType = "cubic-out" | "quart-in-out" | "linear";

export type CameraAngle =
  | "front-top-right"
  | "front-top-left"
  | "front-bottom-right"
  | "top-down"
  | "bottom-up"
  | "back"
  | "front";

export type SpotlightMode =
  | "none"
  | "auto"
  | "cross"
  | "f2l"
  | "f2l-fr"
  | "oll"
  | "pll";

export interface PhaseInput {
  label: string;
  moves: string;
  cameraAngle?: CameraAngle;
  spotlight?: SpotlightMode;
}

export interface CameraCut {
  startMs: number;
  cameraAngle: CameraAngle;
  /** Transition duration in ms (0 = instant hard cut, default 320ms smooth glide). */
  transitionMs?: number;
}

export interface RenderOverlayOptions {
  showPhaseBadge: boolean;
  showMoveTape: boolean;
  showTimer: boolean;
  transparentBackground: boolean;
}

export interface TimelineConfig {
  setupMoves?: string;
  animateScramble?: boolean;
  scrambleTurnDurationMs?: number;
  moves?: string;
  phases?: PhaseInput[];
  /** Standalone idle video duration in ms (used when no moves/phases are provided). */
  idleDurationMs?: number;
  idleLabel?: string;
  cameraAngle?: CameraAngle;
  cameraCuts?: CameraCut[];
  cameraTransitionMs?: number;
  spotlight?: SpotlightMode;
  inspectionMs?: number;
  turnDurationMs?: number;
  pauseBetweenMovesMs?: number;
  pauseBetweenPhasesMs?: number;
  doneHoldMs?: number;
  easing?: EasingType;
}

export type PhaseKind = "SCRAMBLE" | "INSPECTION" | "SOLVE" | "DONE" | "IDLE";

export interface PlannedPhase {
  label: string;
  kind: PhaseKind;
  cameraAngle: CameraAngle;
  spotlight: "none" | "cross" | "f2l" | "f2l-fr" | "oll";
  moves: ParsedMove[];
  startMs: number;
  endMs: number;
}

export interface TimelineSegment {
  kind: "move" | "inspection" | "pause" | "done" | "idle";
  phaseKind: PhaseKind;
  phaseLabel: string;
  phaseIndex: number;
  cameraAngle: CameraAngle;
  spotlight: "none" | "cross" | "f2l" | "f2l-fr" | "oll";
  startMs: number;
  endMs: number;
  stateBefore: CubeState;
  move?: ParsedMove;
  /** 1-based global solve move index (or scramble move index during scramble). */
  stepIndex: number;
  totalSteps: number;
  /** Index of move within its phase (-1 for non-move segments). */
  phaseMoveIndex: number;
  completedMovesInPhase: number;
  phaseMoves: string[];
}

export interface TimelinePlan {
  initialState: CubeState;
  finalState: CubeState;
  easing: EasingType;
  defaultCameraAngle: CameraAngle;
  cameraTransitionMs: number;
  cameraCuts: CameraCut[];
  phases: PlannedPhase[];
  segments: TimelineSegment[];
  totalSolveMoves: number;
  totalScrambleMoves: number;
  solveStartMs: number;
  solveEndMs: number;
  totalDurationMs: number;
}

export interface ActiveMoveState {
  move: ParsedMove;
  progress: number;
  easedProgress: number;
  angleRad: number;
}

export interface TimelineFrameState {
  timeMs: number;
  phaseKind: PhaseKind;
  phaseLabel: string;
  /** Progress (0..1) within the current segment/phase (used for DONE showcase & idle transitions). */
  phaseProgress: number;
  /** Resolved camera angle & normalized direction vector for this frame. */
  cameraAngle: CameraAngle;
  cameraDir: Vec3;
  /** Resolved CFOP spotlight mask for this frame. */
  spotlight: "none" | "cross" | "f2l" | "f2l-fr" | "oll";
  timerMs: number;
  timerRunning: boolean;
  stepIndex: number;
  totalSteps: number;
  phaseMoves: string[];
  activeMoveIndexInPhase: number;
  completedMovesInPhase: number;
  baseState: CubeState;
  activeMove: ActiveMoveState | null;
}

export interface RubikPreset {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  fps: number;
  format: "mp4" | "webm";
  turnDurationMs: number;
  pauseBetweenMovesMs: number;
  pauseBetweenPhasesMs: number;
  inspectionMs: number;
  doneHoldMs: number;
  easing: EasingType;
  showPhaseBadge: boolean;
  showMoveTape: boolean;
  showTimer: boolean;
  transparentBackground: boolean;
  zoom?: number;
}

export interface RenderJobConfig {
  setupMoves?: string;
  animateScramble?: boolean;
  scrambleTurnDurationMs?: number;
  moves?: string;
  phases?: PhaseInput[];
  idleDurationMs?: number;
  idleLabel?: string;
  preset?: string;
  turnDurationMs: number;
  pauseBetweenMovesMs: number;
  pauseBetweenPhasesMs: number;
  inspectionMs: number;
  doneHoldMs: number;
  easing: EasingType;
  fps: number;
  width: number;
  height: number;
  zoom: number;
  cameraAngle: CameraAngle;
  cameraCuts?: CameraCut[];
  cameraTransitionMs: number;
  spotlight: SpotlightMode;
  idleMotion: boolean;
  showcaseOnDone: boolean;
  /** Subtle mechanical recoil/shake on the cube during each turn. */
  turnShake: boolean;
  /** Synthesize speedcube click sound effects per move in preview & exported video. */
  enableSound: boolean;
  format: "mp4" | "webm";
  transparentBackground: boolean;
  showPhaseBadge: boolean;
  showMoveTape: boolean;
  showTimer: boolean;
  /** Embed text/timer overlays into rendered video (false = clean 3D cube video for external editors). */
  embedOverlays: boolean;
  /** Also write a sidecar <outputName>.moves.json file with frame-accurate move timestamps. */
  exportMovesJson: boolean;
  outputName?: string;
}
