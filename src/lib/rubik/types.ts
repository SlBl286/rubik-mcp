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

export type SpotlightPreset =
  | "none"
  | "auto"
  | "cross"
  | "f2l"
  | "f2l-fr"
  | "oll"
  | "pll";

export interface CustomSpotlight {
  /**
   * Pieces or specific stickers to keep lit.
   * Examples:
   * - Center: "D", "U"
   * - Edge piece: "D,F" or "DF"
   * - Corner piece: "D,F,R" or "DFR"
   * - Single sticker on a piece: "U:U,F" or "U@U,F"
   * - Whole layer: "layer:D", "layer:U", "layer:E"
   */
  stickers?: string[];
  /** Alias for stickers. */
  pieces?: string[];
  /** Optional base preset to extend with extra stickers/pieces. */
  base?: "none" | "cross" | "f2l" | "f2l-fr" | "oll";
  /** Always keep all 6 center caps lit (default true when base is set, false when only stickers/pieces are provided). */
  includeCenters?: boolean;
  /** Brightness/color retention for dimmed stickers (0 = dark gray, 1 = full color, default 0.25). */
  dim?: number;
  /** Alias for dim (0..1). */
  dimOpacity?: number;
}

export type SpotlightMode = SpotlightPreset | CustomSpotlight;

export type ResolvedSpotlightPreset = "none" | "cross" | "f2l" | "f2l-fr" | "oll";

export interface ResolvedCustomSpotlight {
  kind: "custom";
  base: ResolvedSpotlightPreset;
  includeCenters: boolean;
  /** Normalized piece keys like "D", "D,F", "D,F,R" (sorted face letters). */
  pieceKeys: string[];
  /** Specific sticker keys like "U:F,U" (localFace:sortedPieceFaces). */
  stickerKeys: string[];
  /** Layer selectors like "U", "D", "E", "F", "B", "R", "L". */
  layers: string[];
  dimOpacity: number;
}

export type ResolvedSpotlight = ResolvedSpotlightPreset | ResolvedCustomSpotlight;

export interface CustomCameraConfig {
  /** Horizontal orbit angle in degrees (0 = +Z front, 45 = front-right, -45 = front-left, 180 = back). */
  azimuthDeg?: number;
  /** Vertical elevation angle in degrees (0 = level, +30 = looking down from above, -30 = looking up). */
  elevationDeg?: number;
  /** Camera distance override: <= 3.5 acts as distance multiplier (1 = default framing); > 3.5 acts as raw 3D distance units. */
  distance?: number;
  /** Camera roll in degrees around view axis (default 0). */
  rollDeg?: number;
  /** Vertical field of view in degrees (default 36). */
  fov?: number;
  /** Optional Y-axis lookAt target offset. */
  lookAtY?: number;
}

export interface CubeLightingConfig {
  preset?: "studio" | "soft" | "dramatic" | "bright";
  ambientIntensity?: number;
  keyIntensity?: number;
  fillIntensity?: number;
  rimIntensity?: number;
  exposure?: number;
}

export interface CubeStyleConfig {
  /** Brand color palette overrides per face color ("W"|"Y"|"G"|"B"|"R"|"O"). */
  colors?: Partial<Record<FaceColor, string>>;
  /** Cubie plastic body color hex (default "#0f1117"). */
  bodyColor?: string;
  /** Sticker size 0.65..0.96 (smaller = thicker border, default 0.895). */
  stickerSize?: number;
  /** Sticker corner radius 0.01..0.35 (default 0.085). */
  stickerRadius?: number;
  /** Sticker roughness 0..1 (lower = glossier, default 0.24). */
  stickerRoughness?: number;
  /** Sticker metalness 0..1 (default 0.04). */
  stickerMetalness?: number;
  /** Clearcoat gloss 0..1 (uses MeshPhysicalMaterial when > 0, default 0). */
  stickerClearcoat?: number;
  /** Body plastic roughness 0..1 (default 0.42). */
  bodyRoughness?: number;
  /** Lighting preset & custom light intensities. */
  lighting?: CubeLightingConfig;
  /** Enable soft drop shadow beneath the cube (default false). */
  dropShadow?: boolean;
  /** Drop shadow opacity 0..1 (default 0.35). */
  shadowOpacity?: number;
  /** Solid background color or CSS gradient when transparentBackground is false. */
  backgroundColor?: string;
}

export type LabelPosition =
  | "top"
  | "top-left"
  | "top-right"
  | "center"
  | "bottom"
  | "bottom-left"
  | "bottom-right";

export interface OverlayLabel {
  text: string;
  /** Start time in ms (default 0). */
  atMs?: number;
  /** Duration in ms (if omitted, stays visible until end of clip). */
  durationMs?: number;
  /** Position preset (default "bottom"). */
  pos?: LabelPosition;
  /** Font size in px at 1080p scale (default 44). */
  fontSize?: number;
  /** Text color (default "#ffffff"). */
  color?: string;
  /** Pill background color (default "rgba(15, 23, 42, 0.78)"). Use "transparent" for text-only. */
  backgroundColor?: string;
  /** Fade in/out duration in ms (default 150). */
  fadeMs?: number;
}

export type PauseBeforeSpec = number[] | Record<string, number>;

export interface PhaseInput {
  label: string;
  moves: string;
  cameraAngle?: CameraAngle;
  camera?: CustomCameraConfig;
  spotlight?: SpotlightMode;
  pauseBefore?: PauseBeforeSpec;
  holdBefore?: Record<string, number>;
}

export interface CameraCut {
  startMs: number;
  cameraAngle?: CameraAngle;
  camera?: CustomCameraConfig;
  /** Transition duration in ms (0 = instant hard cut, default 320ms smooth glide). */
  transitionMs?: number;
}

export interface RenderOverlayOptions {
  showPhaseBadge: boolean;
  showMoveTape: boolean;
  showTimer: boolean;
  transparentBackground: boolean;
  labels?: OverlayLabel[];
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
  camera?: CustomCameraConfig;
  cameraCuts?: CameraCut[];
  cameraTransitionMs?: number;
  spotlight?: SpotlightMode;
  dimOpacity?: number;
  inspectionMs?: number;
  turnDurationMs?: number;
  pauseBetweenMovesMs?: number;
  pauseBetweenPhasesMs?: number;
  /** Per-move pause BEFORE executing a move: array indexed by 0-based move index, or map of index/move notation -> ms. */
  pauseBefore?: PauseBeforeSpec;
  /** Map of move notation (e.g. {"U": 600}) or 0-based index -> ms to hold before that move. */
  holdBefore?: Record<string, number>;
  doneHoldMs?: number;
  easing?: EasingType;
}

export type PhaseKind = "SCRAMBLE" | "INSPECTION" | "SOLVE" | "DONE" | "IDLE";

export interface PlannedPhase {
  label: string;
  kind: PhaseKind;
  cameraAngle: CameraAngle;
  camera?: CustomCameraConfig;
  spotlight: ResolvedSpotlight;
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
  camera?: CustomCameraConfig;
  spotlight: ResolvedSpotlight;
  startMs: number;
  endMs: number;
  stateBefore: CubeState;
  move?: ParsedMove;
  /** Set on pre-move emphasis pause segments so layer highlight / arrow can preview the upcoming move. */
  upcomingMove?: ParsedMove;
  /** Extra pauseBeforeMs that immediately preceded this move segment (for exportMovesJson). */
  pauseBeforeMs?: number;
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
  defaultCamera?: CustomCameraConfig;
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
  /** Resolved optional continuous camera parameters (rollDeg, distance, fov, lookAtY). */
  cameraRollDeg: number;
  cameraDistance?: number;
  cameraFov?: number;
  cameraLookAtY?: number;
  /** Resolved spotlight mask for this frame (preset string or custom piece/sticker config). */
  spotlight: ResolvedSpotlight;
  timerMs: number;
  timerRunning: boolean;
  stepIndex: number;
  totalSteps: number;
  phaseMoves: string[];
  activeMoveIndexInPhase: number;
  completedMovesInPhase: number;
  baseState: CubeState;
  activeMove: ActiveMoveState | null;
  /** Non-null during pre-move emphasis pause segments (pauseBefore/holdBefore). */
  upcomingMove?: ParsedMove | null;
  /** Progress (0..1) through the current pauseBefore segment when upcomingMove is set. */
  upcomingMoveProgress?: number;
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
  /** Fast 480p / 12fps preview render mode for checking cube state, pacing, and camera angles. */
  draft?: boolean;
  turnDurationMs: number;
  pauseBetweenMovesMs: number;
  pauseBetweenPhasesMs: number;
  pauseBefore?: PauseBeforeSpec;
  holdBefore?: Record<string, number>;
  inspectionMs: number;
  doneHoldMs: number;
  easing: EasingType;
  fps: number;
  width: number;
  height: number;
  zoom: number;
  cameraAngle: CameraAngle;
  camera?: CustomCameraConfig;
  cameraCuts?: CameraCut[];
  cameraTransitionMs: number;
  spotlight: SpotlightMode;
  /** Brightness/color retention for dimmed stickers (0 = dark gray, 1 = full color). */
  dimOpacity?: number;
  /** Highlight the currently turning (or upcoming) layer during moves. */
  highlightLayer: boolean;
  /** Render a 3D curved turn direction arrow around the rotating layer. */
  turnArrow: boolean;
  /** Custom cube appearance, palette, lighting, drop shadow, and background. */
  cubeStyle?: CubeStyleConfig;
  /** Solid CSS background color shorthand when transparentBackground is false. */
  backgroundColor?: string;
  /** Timed text overlay labels (full Vietnamese UTF-8 support). */
  labels?: OverlayLabel[];
  idleMotion: boolean;
  showcaseOnDone: boolean;
  /** Subtle mechanical recoil/shake on the cube during each turn. */
  turnShake: boolean;
  /** Synthesize speedcube click sound effects per move in preview & exported video. */
  enableSound: boolean;
  format: "mp4" | "webm";
  transparentBackground: boolean;
  /** Optional FFmpeg CRF (0..63; higher = smaller file, lower = higher quality). */
  crf?: number;
  /** Optional FFmpeg video bitrate (e.g. "2M", "1500k"). */
  bitrate?: string;
  /** Optional keyframe interval in ms (e.g. 500 or 1000) for smoother scrubbing/seeking. */
  keyframeIntervalMs?: number;
  showPhaseBadge: boolean;
  showMoveTape: boolean;
  showTimer: boolean;
  /** Embed text/timer overlays into rendered video (false = clean 3D cube video for external editors). */
  embedOverlays: boolean;
  /** Also write a sidecar <outputName>.moves.json file with frame-accurate move timestamps. */
  exportMovesJson: boolean;
  outputName?: string;
}
