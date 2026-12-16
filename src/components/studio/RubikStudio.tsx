"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Film,
  Camera,
  FolderOpen,
  Plug,
  LogOut,
  User,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Layers,
  Sliders,
  Eye,
  Clock,
  Grid2x2,
  Box,
  LayoutGrid,
  Download,
} from "lucide-react";
import { playMoveSound } from "@/lib/rubik/sound";
import {
  CubeDiagramPreview,
  RubikStage,
  formatStackmatTime,
} from "@/components/cube";
import type { AuthenticatedUser } from "./LoginScreen";
import { ExportsModal } from "./ExportsModal";
import { McpConnectModal } from "./McpConnectModal";
import {
  CAMERA_ANGLE_LABELS,
  RUBIK_CASE_PRESETS,
  RUBIK_PRESETS,
  SPOTLIGHT_LABELS,
  buildTimelinePlan,
  evaluateTimeline,
  getPresetById,
  isCubeSolved,
  resolveRenderConfig,
  tryParseMoves,
  type CameraAngle,
  type CameraCut,
  type CubeLightingConfig,
  type CubeStyleConfig,
  type CustomCameraConfig,
  type EasingType,
  type LabelPosition,
  type OverlayLabel,
  type PauseBeforeSpec,
  type PhaseInput,
  type RenderJobConfig,
  type RubikCasePreset,
  type SpotlightMode,
  type SpotlightPreset,
} from "@/lib/rubik";

type StudioTab = "script" | "visual" | "timing" | "export";
type PreviewMode = "3d" | "net" | "top-down";

const CAMERA_ANGLE_OPTIONS = Object.entries(CAMERA_ANGLE_LABELS) as [
  CameraAngle,
  string,
][];

const SPOTLIGHT_OPTIONS = Object.entries(SPOTLIGHT_LABELS) as [
  SpotlightPreset,
  string,
][];

const LABEL_POS_OPTIONS: Array<[LabelPosition, string]> = [
  ["bottom", "Dưới giữa"],
  ["top", "Trên giữa"],
  ["center", "Chính giữa"],
  ["top-left", "Trên trái"],
  ["top-right", "Trên phải"],
  ["bottom-left", "Dưới trái"],
  ["bottom-right", "Dưới phải"],
];

function parseCustomStickersInput(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const sep = trimmed.includes(";") ? /;+/ : /\s+/;
  return trimmed
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parsePauseBeforeInput(raw: string): PauseBeforeSpec | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes(":")) {
    const map: Record<string, number> = {};
    for (const part of trimmed.split(/[,;]+/)) {
      const [k, v] = part.split(":").map((s) => s.trim());
      const num = Number(v);
      if (k && Number.isFinite(num) && num > 0) {
        map[k] = num;
      }
    }
    return Object.keys(map).length > 0 ? map : undefined;
  }
  const arr = trimmed
    .split(/[,;\s]+/)
    .map((s) => Number(s.trim()))
    .map((n) => (Number.isFinite(n) && n > 0 ? n : 0));
  return arr.some((n) => n > 0) ? arr : undefined;
}

const DEFAULT_SETUP =
  "F R U' R' U R U R2 F' R U R U' R' R U2 R' U' R U' R' F' U' F U R U' R'";

const DEFAULT_PHASES: PhaseInput[] = [
  { label: "F2L LAST PAIR", moves: "R U R' U' F' U F" },
  { label: "OLL (SUNE)", moves: "R U R' U R U2 R'" },
  { label: "PLL (T-PERM)", moves: "R U R' U' R' F R2 U' R' U' R U R' F'" },
];

interface RenderResultState {
  kind: "video" | "image";
  outputPath: string;
  downloadUrl?: string;
  movesJsonPath?: string;
  movesJsonDownloadUrl?: string;
  durationMs?: number;
  timeMs?: number;
  width: number;
  height: number;
  fps?: number;
  frameCount?: number;
  format: string;
}

export interface RubikStudioProps {
  user?: AuthenticatedUser;
  onLogout?: () => void;
}

export const RubikStudio: React.FC<RubikStudioProps> = ({ user, onLogout }) => {
  // Navigation & workspace tabs
  const [activeTab, setActiveTab] = useState<StudioTab>("script");
  const [previewMode, setPreviewMode] = useState<PreviewMode>("3d");
  const [mcpModalOpen, setMcpModalOpen] = useState<boolean>(false);
  const [exportsModalOpen, setExportsModalOpen] = useState<boolean>(false);

  // Script & Moves
  const [presetId, setPresetId] = useState<string>("shorts_speedsolve");
  const [mode, setMode] = useState<"phases" | "single" | "idle">("phases");
  const [setupMoves, setSetupMoves] = useState<string>(DEFAULT_SETUP);
  const [animateScramble, setAnimateScramble] = useState<boolean>(false);
  const [singleMoves, setSingleMoves] = useState<string>(
    "R U R' U' R' F R2 U' R' U' R U R' F'"
  );
  const [phases, setPhases] = useState<PhaseInput[]>(DEFAULT_PHASES);
  const [idleDurationMs, setIdleDurationMs] = useState<number>(4000);
  const [idleLabel, setIdleLabel] = useState<string>("IDLE");
  const [pauseBeforeInput, setPauseBeforeInput] = useState<string>("");

  // Visuals, Spotlight, Camera & Style
  const [width, setWidth] = useState<number>(1080);
  const [height, setHeight] = useState<number>(1920);
  const [zoom, setZoom] = useState<number>(1);
  const [cameraAngle, setCameraAngle] =
    useState<CameraAngle>("front-top-right");
  const [useCustomCamera, setUseCustomCamera] = useState<boolean>(false);
  const [camAzimuth, setCamAzimuth] = useState<number>(42);
  const [camElevation, setCamElevation] = useState<number>(28);
  const [camRoll, setCamRoll] = useState<number>(0);
  const [camDistance, setCamDistance] = useState<number>(1);
  const [cameraCuts, setCameraCuts] = useState<CameraCut[]>([]);
  const [cameraTransitionMs, setCameraTransitionMs] = useState<number>(320);

  const [spotlight, setSpotlight] = useState<SpotlightPreset>("none");
  const [customStickersInput, setCustomStickersInput] = useState<string>("");
  const [dimOpacity, setDimOpacity] = useState<number>(0);
  const [highlightLayer, setHighlightLayer] = useState<boolean>(false);
  const [turnArrow, setTurnArrow] = useState<boolean>(false);

  const [useCustomStyle, setUseCustomStyle] = useState<boolean>(false);
  const [lightingPreset, setLightingPreset] =
    useState<NonNullable<CubeLightingConfig["preset"]>>("studio");
  const [stickerSize, setStickerSize] = useState<number>(0.895);
  const [stickerRoughness, setStickerRoughness] = useState<number>(0.24);
  const [stickerClearcoat, setStickerClearcoat] = useState<number>(0);
  const [bodyColor, setBodyColor] = useState<string>("#0f1117");
  const [dropShadow, setDropShadow] = useState<boolean>(false);
  const [backgroundColor, setBackgroundColor] = useState<string>("");
  const [transparentBackground, setTransparentBackground] =
    useState<boolean>(false);

  // Timing, Motion & Overlays
  const [turnDurationMs, setTurnDurationMs] = useState<number>(145);
  const [pauseBetweenMovesMs, setPauseBetweenMovesMs] = useState<number>(15);
  const [pauseBetweenPhasesMs, setPauseBetweenPhasesMs] = useState<number>(180);
  const [inspectionMs, setInspectionMs] = useState<number>(700);
  const [doneHoldMs, setDoneHoldMs] = useState<number>(2400);
  const [easing, setEasing] = useState<EasingType>("cubic-out");
  const [idleMotion, setIdleMotion] = useState<boolean>(true);
  const [showcaseOnDone, setShowcaseOnDone] = useState<boolean>(true);
  const [turnShake, setTurnShake] = useState<boolean>(true);
  const [enableSound, setEnableSound] = useState<boolean>(true);
  const [showPhaseBadge, setShowPhaseBadge] = useState<boolean>(true);
  const [showMoveTape, setShowMoveTape] = useState<boolean>(true);
  const [showTimer, setShowTimer] = useState<boolean>(true);
  const [embedOverlays, setEmbedOverlays] = useState<boolean>(true);
  const [labels, setLabels] = useState<OverlayLabel[]>([]);

  // Export & Diagrams
  const [fps, setFps] = useState<number>(60);
  const [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [draftMode, setDraftMode] = useState<boolean>(false);
  const [useAsyncRender, setUseAsyncRender] = useState<boolean>(true);
  const [exportMovesJson, setExportMovesJson] = useState<boolean>(false);
  const [outputName, setOutputName] = useState<string>("");
  const [crfInput, setCrfInput] = useState<string>("");
  const [bitrateInput, setBitrateInput] = useState<string>("");
  const [keyframeIntervalInput, setKeyframeIntervalInput] = useState<string>("");

  // Diagram-specific options
  const [diagramTitle, setDiagramTitle] = useState<string>("");
  const [diagramSubtitle, setDiagramSubtitle] = useState<string>("");
  const [diagramShowLabels, setDiagramShowLabels] = useState<boolean>(true);
  const [caseFilter, setCaseFilter] = useState<
    "ALL" | "OLL" | "PLL" | "F2L" | "CROSS"
  >("ALL");

  // Playback & Render Status
  const [timeMs, setTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [isExportingImage, setIsExportingImage] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<RenderResultState | null>(
    null
  );
  const [renderJobProgress, setRenderJobProgress] = useState<{
    jobId: string;
    status: string;
    progress: number;
    currentFrame: number;
    totalFrames: number;
  } | null>(null);
  const [ffmpegStatus, setFfmpegStatus] = useState<{
    checked: boolean;
    available: boolean;
    message?: string;
  }>({ checked: false, available: true });

  useEffect(() => {
    fetch("/api/system")
      .then((res) => res.json())
      .then((data) => {
        setFfmpegStatus({
          checked: true,
          available: Boolean(data.ffmpegAvailable),
          message: data.message,
        });
      })
      .catch(() => {
        setFfmpegStatus({ checked: true, available: true });
      });
  }, []);

  const applyPreset = (id: string) => {
    const preset = getPresetById(id);
    if (!preset) return;
    setPresetId(preset.id);
    setWidth(preset.width);
    setHeight(preset.height);
    setZoom(preset.zoom ?? 1);
    setFps(preset.fps);
    setFormat(preset.format);
    setTurnDurationMs(preset.turnDurationMs);
    setPauseBetweenMovesMs(preset.pauseBetweenMovesMs);
    setPauseBetweenPhasesMs(preset.pauseBetweenPhasesMs);
    setInspectionMs(preset.inspectionMs);
    setDoneHoldMs(preset.doneHoldMs);
    setEasing(preset.easing);
    setShowPhaseBadge(preset.showPhaseBadge);
    setShowMoveTape(preset.showMoveTape);
    setShowTimer(preset.showTimer);
    setTransparentBackground(preset.transparentBackground);
  };

  const applyCasePreset = (c: RubikCasePreset) => {
    setMode("single");
    setSetupMoves(c.setupMoves);
    setSingleMoves(c.solutionMoves);
    setAnimateScramble(false);
    setCustomStickersInput("");
    if (typeof c.spotlight === "string") {
      setSpotlight(c.spotlight);
    }
    setDiagramTitle(c.name);
    setDiagramSubtitle(c.solutionMoves);
    setOutputName(c.id);
    setTimeMs(0);
    setIsPlaying(false);
    if (previewMode !== "3d") {
      setPreviewMode(c.recommendedDiagram);
    }
  };

  const validation = useMemo(() => {
    const setupRes = tryParseMoves(setupMoves);
    if (!setupRes.ok) {
      return { ok: false as const, error: `Setup moves: ${setupRes.error}` };
    }
    if (mode === "phases") {
      for (let i = 0; i < phases.length; i++) {
        const res = tryParseMoves(phases[i].moves);
        if (!res.ok) {
          return {
            ok: false as const,
            error: `Phase "${phases[i].label || `#${i + 1}`}": ${res.error}`,
          };
        }
      }
    } else if (mode === "single") {
      const res = tryParseMoves(singleMoves);
      if (!res.ok) {
        return { ok: false as const, error: `Moves: ${res.error}` };
      }
    }
    return { ok: true as const };
  }, [setupMoves, mode, phases, singleMoves]);

  const resolvedSpotlightInput: SpotlightMode = useMemo(() => {
    const customList = parseCustomStickersInput(customStickersInput);
    if (customList.length > 0) {
      return { stickers: customList, dim: dimOpacity };
    }
    return spotlight;
  }, [customStickersInput, dimOpacity, spotlight]);

  const resolvedCustomCamera: CustomCameraConfig | undefined = useMemo(
    () =>
      useCustomCamera
        ? {
            azimuthDeg: camAzimuth,
            elevationDeg: camElevation,
            rollDeg: camRoll,
            distance: camDistance,
          }
        : undefined,
    [useCustomCamera, camAzimuth, camElevation, camRoll, camDistance]
  );

  const resolvedCubeStyle: CubeStyleConfig | undefined = useMemo(() => {
    const bgTrimmed = backgroundColor.trim();
    if (!useCustomStyle && !bgTrimmed) return undefined;
    return {
      ...(useCustomStyle
        ? {
            bodyColor,
            stickerSize,
            stickerRoughness,
            stickerClearcoat,
            dropShadow,
            lighting: { preset: lightingPreset },
          }
        : {}),
      ...(bgTrimmed ? { backgroundColor: bgTrimmed } : {}),
    };
  }, [
    useCustomStyle,
    bodyColor,
    stickerSize,
    stickerRoughness,
    stickerClearcoat,
    dropShadow,
    lightingPreset,
    backgroundColor,
  ]);

  const parsedPauseBefore = useMemo(
    () => parsePauseBeforeInput(pauseBeforeInput),
    [pauseBeforeInput]
  );

  const activeConfig: RenderJobConfig = useMemo(
    () =>
      resolveRenderConfig({
        preset: presetId,
        draft: draftMode,
        setupMoves,
        animateScramble: mode === "idle" ? false : animateScramble,
        moves: mode === "single" ? singleMoves : undefined,
        phases: mode === "phases" ? phases : undefined,
        idleDurationMs: mode === "idle" ? idleDurationMs : undefined,
        idleLabel: mode === "idle" ? idleLabel : undefined,
        width,
        height,
        zoom,
        cameraAngle,
        camera: resolvedCustomCamera,
        spotlight: resolvedSpotlightInput,
        dimOpacity,
        highlightLayer,
        turnArrow,
        cubeStyle: resolvedCubeStyle,
        backgroundColor: backgroundColor.trim() || undefined,
        labels: labels.length > 0 ? labels : undefined,
        cameraCuts: cameraCuts.length > 0 ? cameraCuts : undefined,
        cameraTransitionMs,
        idleMotion,
        showcaseOnDone,
        turnShake,
        enableSound,
        fps,
        format,
        crf: crfInput.trim() ? Number(crfInput) : undefined,
        bitrate: bitrateInput.trim() || undefined,
        keyframeIntervalMs: keyframeIntervalInput.trim()
          ? Number(keyframeIntervalInput)
          : undefined,
        turnDurationMs,
        pauseBetweenMovesMs,
        pauseBetweenPhasesMs,
        pauseBefore: parsedPauseBefore,
        inspectionMs,
        doneHoldMs,
        easing,
        showPhaseBadge,
        showMoveTape,
        showTimer,
        embedOverlays,
        exportMovesJson,
        transparentBackground,
        outputName: outputName.trim() || undefined,
      }),
    [
      presetId,
      draftMode,
      setupMoves,
      animateScramble,
      mode,
      singleMoves,
      phases,
      idleDurationMs,
      idleLabel,
      width,
      height,
      zoom,
      cameraAngle,
      resolvedCustomCamera,
      resolvedSpotlightInput,
      dimOpacity,
      highlightLayer,
      turnArrow,
      resolvedCubeStyle,
      backgroundColor,
      labels,
      cameraCuts,
      cameraTransitionMs,
      idleMotion,
      showcaseOnDone,
      turnShake,
      enableSound,
      fps,
      format,
      crfInput,
      bitrateInput,
      keyframeIntervalInput,
      turnDurationMs,
      pauseBetweenMovesMs,
      pauseBetweenPhasesMs,
      parsedPauseBefore,
      inspectionMs,
      doneHoldMs,
      easing,
      showPhaseBadge,
      showMoveTape,
      showTimer,
      embedOverlays,
      exportMovesJson,
      transparentBackground,
      outputName,
    ]
  );

  const plan = useMemo(() => {
    if (!validation.ok) return null;
    try {
      return buildTimelinePlan(activeConfig);
    } catch {
      return null;
    }
  }, [validation.ok, activeConfig]);

  const fallbackPlan = useMemo(() => buildTimelinePlan({ moves: "" }), []);
  const safePlan = plan ?? fallbackPlan;

  useEffect(() => {
    setTimeMs((prev) => Math.min(prev, safePlan.totalDurationMs));
  }, [safePlan.totalDurationMs]);

  const lastTickRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPlaying) {
      lastTickRef.current = null;
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      if (lastTickRef.current === null) lastTickRef.current = now;
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      setTimeMs((prev) => {
        const next = prev + delta;
        if (next >= safePlan.totalDurationMs) {
          setIsPlaying(false);
          return safePlan.totalDurationMs;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, safePlan.totalDurationMs]);

  const frameState = useMemo(
    () => evaluateTimeline(safePlan, timeMs),
    [safePlan, timeMs]
  );

  const lastSoundKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isPlaying || !enableSound) {
      if (!isPlaying) lastSoundKeyRef.current = null;
      return;
    }
    if (frameState.activeMove) {
      const key = `${frameState.phaseKind}:${frameState.phaseLabel}:${frameState.stepIndex}:${frameState.activeMoveIndexInPhase}`;
      if (lastSoundKeyRef.current !== key) {
        lastSoundKeyRef.current = key;
        playMoveSound(frameState.activeMove.move, turnDurationMs);
      }
    }
  }, [
    isPlaying,
    enableSound,
    frameState.activeMove,
    frameState.phaseKind,
    frameState.phaseLabel,
    frameState.stepIndex,
    frameState.activeMoveIndexInPhase,
    turnDurationMs,
  ]);

  const endsSolved = useMemo(
    () => isCubeSolved(safePlan.finalState),
    [safePlan.finalState]
  );

  const filteredCases = useMemo(
    () =>
      caseFilter === "ALL"
        ? RUBIK_CASE_PRESETS
        : RUBIK_CASE_PRESETS.filter((c) => c.category === caseFilter),
    [caseFilter]
  );

  const previewMaxH = 580;
  const previewMaxW = 460;
  const previewScale = Math.min(previewMaxW / width, previewMaxH / height);
  const previewBoxW = Math.round(width * previewScale);
  const previewBoxH = Math.round(height * previewScale);

  const handleRenderVideo = async () => {
    if (!validation.ok) return;
    setIsRendering(true);
    setRenderError(null);
    setRenderResult(null);
    setRenderJobProgress(null);

    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...activeConfig, async: useAsyncRender }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Render failed");

      if (useAsyncRender && data.jobId) {
        setRenderJobProgress({
          jobId: data.jobId,
          status: data.status ?? "queued",
          progress: 0,
          currentFrame: 0,
          totalFrames: data.estimatedFrames ?? 0,
        });

        while (true) {
          await new Promise((r) => setTimeout(r, 900));
          const pollRes = await fetch(`/api/render/${data.jobId}`);
          const job = await pollRes.json();
          if (!pollRes.ok) {
            throw new Error(job.error || "Failed to poll render job");
          }
          setRenderJobProgress({
            jobId: job.jobId,
            status: job.status,
            progress: job.progress ?? 0,
            currentFrame: job.currentFrame ?? 0,
            totalFrames: job.totalFrames ?? 0,
          });
          if (job.status === "completed") {
            setRenderResult({ kind: "video", ...(job.result ?? {}) });
            break;
          }
          if (job.status === "failed") {
            throw new Error(job.error || "Async render job failed");
          }
        }
      } else {
        setRenderResult({ kind: "video", ...data });
      }
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRendering(false);
    }
  };

  const handleExportImage = async () => {
    if (!validation.ok) return;
    setIsExportingImage(true);
    setRenderError(null);
    setRenderResult(null);

    try {
      const res = await fetch("/api/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...activeConfig,
          timeMs: Math.round(timeMs),
          imageFormat: "png",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Image export failed");
      setRenderResult({ kind: "image", ...data });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExportingImage(false);
    }
  };

  const tabs: Array<{
    id: StudioTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: "script", label: "1. Kịch bản", icon: <Layers className="w-4 h-4" /> },
    {
      id: "visual",
      label: "2. Góc nhìn & Style",
      icon: <Eye className="w-4 h-4" />,
    },
    { id: "timing", label: "3. Nhịp & Chữ", icon: <Clock className="w-4 h-4" /> },
    {
      id: "export",
      label: "4. Xuất & Sơ đồ",
      icon: <Download className="w-4 h-4" />,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Compact Sticky Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-5 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight leading-tight">
                Rubik Studio
              </h1>
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <span>
                  {activeConfig.width}×{activeConfig.height}
                </span>
                <span>•</span>
                <span>{activeConfig.fps} fps</span>
                <span>•</span>
                <span>{(safePlan.totalDurationMs / 1000).toFixed(2)}s</span>
                {draftMode && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                    DRAFT
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setExportsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Outputs
            </button>
            <button
              type="button"
              onClick={() => setMcpModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-indigo-300 cursor-pointer"
            >
              <Plug className="w-3.5 h-3.5" /> MCP
            </button>
            <button
              type="button"
              onClick={() => void handleRenderVideo()}
              disabled={isRendering || !validation.ok}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold text-white shadow-lg shadow-indigo-950/50 cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              {isRendering
                ? renderJobProgress
                  ? `Đang render ${Math.round(renderJobProgress.progress * 100)}%`
                  : "Đang render..."
                : draftMode
                  ? "Render Draft"
                  : "Export Video"}
            </button>
            {user && onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title={`Đăng xuất (${user.username})`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
              >
                <User className="w-3.5 h-3.5" />
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {ffmpegStatus.checked && !ffmpegStatus.available && (
        <div className="max-w-7xl mx-auto px-5 pt-4">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              Chưa tìm thấy FFmpeg trên PATH ({ffmpegStatus.message}). Xem trước
              3D và xuất sơ đồ 2D vẫn hoạt động bình thường.
            </span>
          </div>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <main className="max-w-7xl mx-auto px-5 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Clean 4-Tab Editor */}
        <section className="lg:col-span-7 space-y-4">
          {/* Tab Bar */}
          <div className="grid grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-slate-900/90 border border-slate-800">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-indigo-600 text-white shadow"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
                  }`}
                >
                  {tab.icon}
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Validation error banner */}
          {!validation.ok && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validation.error}</span>
            </div>
          )}

          {/* TAB 1: KỊCH BẢN (SCRIPT / MOVES) */}
          {activeTab === "script" && (
            <div className="space-y-4">
              {/* Quick Presets */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">
                    Preset khung hình &amp; nhịp
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {endsSolved ? "Kết thúc: Đã giải ✓" : "Kết thúc: Chưa giải"}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {RUBIK_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        presetId === p.id
                          ? "bg-indigo-500/20 border-indigo-400/70 text-indigo-100"
                          : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {p.width}×{p.height} • {p.format.toUpperCase()}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Mode + Setup + Moves */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                    {(
                      [
                        ["phases", "Theo Phase"],
                        ["single", "1 Chuỗi Move"],
                        ["idle", "Idle / Đứng yên"],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                          mode === m
                            ? "bg-indigo-600 text-white"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Quick Load Case */}
                  <select
                    value=""
                    onChange={(e) => {
                      const found = RUBIK_CASE_PRESETS.find(
                        (c) => c.id === e.target.value
                      );
                      if (found) applyCasePreset(found);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-amber-200 cursor-pointer"
                  >
                    <option value="">⚡ Nạp nhanh trường hợp mẫu...</option>
                    {RUBIK_CASE_PRESETS.map((c) => (
                      <option key={c.id} value={c.id}>
                        [{c.category}] {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Setup / Scramble */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">
                      Thế ban đầu (Setup / Scramble)
                    </span>
                    {mode !== "idle" && (
                      <label className="inline-flex items-center gap-1.5 text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={animateScramble}
                          onChange={(e) => setAnimateScramble(e.target.checked)}
                        />
                        Quay hiệu ứng xáo
                      </label>
                    )}
                  </div>
                  <input
                    type="text"
                    value={setupMoves}
                    onChange={(e) => setSetupMoves(e.target.value)}
                    placeholder="vd: R U2 R' U' R U' R' (để trống = khối đã giải)"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs"
                  />
                </div>

                {/* Single Moves */}
                {mode === "single" && (
                  <label className="block space-y-1.5 text-xs">
                    <span className="text-slate-300 font-medium">
                      Chuỗi công thức (WCA Notation)
                    </span>
                    <textarea
                      rows={3}
                      value={singleMoves}
                      onChange={(e) => setSingleMoves(e.target.value)}
                      placeholder="R U R' U' R' F R2 U' R' U' R U R' F'"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs"
                    />
                  </label>
                )}

                {/* Multi-Phase */}
                {mode === "phases" && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">
                        Danh sách Phase
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPhases((p) => [
                            ...p,
                            { label: `STEP ${p.length + 1}`, moves: "R U R' U'" },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/30 font-medium cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Thêm Phase
                      </button>
                    </div>
                    <div className="space-y-2">
                      {phases.map((phase, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2"
                        >
                          <div className="grid grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              value={phase.label}
                              onChange={(e) => {
                                const copy = [...phases];
                                copy[idx] = {
                                  ...copy[idx],
                                  label: e.target.value,
                                };
                                setPhases(copy);
                              }}
                              placeholder="Tên phase"
                              className="col-span-4 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-semibold"
                            />
                            <select
                              value={phase.cameraAngle ?? ""}
                              onChange={(e) => {
                                const copy = [...phases];
                                copy[idx] = {
                                  ...copy[idx],
                                  cameraAngle: e.target.value
                                    ? (e.target.value as CameraAngle)
                                    : undefined,
                                };
                                setPhases(copy);
                              }}
                              className="col-span-3 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300"
                            >
                              <option value="">Cam mặc định</option>
                              {CAMERA_ANGLE_OPTIONS.map(([val, lbl]) => (
                                <option key={val} value={val}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                            <select
                              value={
                                typeof phase.spotlight === "string"
                                  ? phase.spotlight
                                  : ""
                              }
                              onChange={(e) => {
                                const copy = [...phases];
                                copy[idx] = {
                                  ...copy[idx],
                                  spotlight: e.target.value
                                    ? (e.target.value as SpotlightPreset)
                                    : undefined,
                                };
                                setPhases(copy);
                              }}
                              className="col-span-4 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-amber-200"
                            >
                              <option value="">Spotlight chung</option>
                              {SPOTLIGHT_OPTIONS.map(([val, lbl]) => (
                                <option key={val} value={val}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                setPhases(phases.filter((_, i) => i !== idx))
                              }
                              disabled={phases.length <= 1}
                              className="col-span-1 p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={phase.moves}
                            onChange={(e) => {
                              const copy = [...phases];
                              copy[idx] = { ...copy[idx], moves: e.target.value };
                              setPhases(copy);
                            }}
                            placeholder="Moves..."
                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 font-mono text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Idle Mode */}
                {mode === "idle" && (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Thời lượng Idle (ms)</span>
                      <input
                        type="number"
                        min={500}
                        max={60000}
                        step={500}
                        value={idleDurationMs}
                        onChange={(e) =>
                          setIdleDurationMs(Number(e.target.value) || 2000)
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Nhãn Phase</span>
                      <input
                        type="text"
                        value={idleLabel}
                        onChange={(e) => setIdleLabel(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                      />
                    </label>
                  </div>
                )}

                {/* Per-move pause emphasis */}
                {mode !== "idle" && (
                  <label className="block space-y-1 text-xs pt-2 border-t border-slate-800/80">
                    <span className="text-slate-400">
                      Ngắt nhịp nhấn mạnh trước từng nước (vd:{" "}
                      <code className="text-indigo-300">0, 600, 0</code> hoặc{" "}
                      <code className="text-indigo-300">U:600, R&apos;:400</code>)
                    </span>
                    <input
                      type="text"
                      value={pauseBeforeInput}
                      onChange={(e) => setPauseBeforeInput(e.target.value)}
                      placeholder="Để trống nếu xoay đều"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: GÓC NHÌN & STYLE */}
          {activeTab === "visual" && (
            <div className="space-y-4">
              {/* Teaching Aids */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="text-xs font-semibold text-slate-300">
                  Hỗ trợ dạy học &amp; Spotlight theo viên
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setHighlightLayer((v) => !v)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      highlightLayer
                        ? "bg-amber-500/15 border-amber-400/60 text-amber-100"
                        : "bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <div className="font-semibold">✨ Tô sáng tầng sắp xoay</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      Phát sáng mặt đang / sắp xoay
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTurnArrow((v) => !v)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      turnArrow
                        ? "bg-amber-500/15 border-amber-400/60 text-amber-100"
                        : "bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <div className="font-semibold">↪ Mũi tên hướng xoay 3D</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      Vẽ mũi tên cong theo chiều R / U&apos;
                    </div>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                  <label className="space-y-1">
                    <span className="text-slate-400">Spotlight Preset</span>
                    <select
                      value={spotlight}
                      onChange={(e) =>
                        setSpotlight(e.target.value as SpotlightPreset)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-amber-100"
                    >
                      {SPOTLIGHT_OPTIONS.map(([val, lbl]) => (
                        <option key={val} value={val}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-slate-400">
                      Hoặc chọn từng viên (vd: <code>D D,F D,R</code>,{" "}
                      <code>U:U,F</code>)
                    </span>
                    <input
                      type="text"
                      value={customStickersInput}
                      onChange={(e) => setCustomStickersInput(e.target.value)}
                      placeholder="Ghi đè preset khi có nhập"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-amber-100"
                    />
                  </label>
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">
                      Độ sáng phần bị làm mờ (dimOpacity:{" "}
                      <strong className="text-slate-200">
                        {Math.round(dimOpacity * 100)}%
                      </strong>
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => setDimOpacity(0)}
                      className="text-[11px] text-amber-300 hover:underline cursor-pointer"
                    >
                      Đặt 0% (tối đen)
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.85}
                    step={0.05}
                    value={dimOpacity}
                    onChange={(e) => setDimOpacity(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>
              </div>

              {/* Camera Controls */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-300">Camera</span>
                  <div className="inline-flex p-0.5 rounded-lg bg-slate-950 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => setUseCustomCamera(false)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer ${
                        !useCustomCamera
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400"
                      }`}
                    >
                      Góc cố định
                    </button>
                    <button
                      type="button"
                      onClick={() => setUseCustomCamera(true)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer ${
                        useCustomCamera
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400"
                      }`}
                    >
                      Góc liên tục
                    </button>
                  </div>
                </div>

                {!useCustomCamera ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-slate-400">Góc Camera</span>
                      <select
                        value={cameraAngle}
                        onChange={(e) =>
                          setCameraAngle(e.target.value as CameraAngle)
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                      >
                        {CAMERA_ANGLE_OPTIONS.map(([val, lbl]) => (
                          <option key={val} value={val}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-400">
                          Zoom ({zoom.toFixed(2)}x)
                        </span>
                        <button
                          type="button"
                          onClick={() => setZoom(1)}
                          className="text-indigo-300 text-[11px] cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={1.8}
                        step={0.05}
                        value={zoom}
                        onChange={(e) => setZoom(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Azimuth ({camAzimuth}°)
                      </span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={camAzimuth}
                        onChange={(e) => setCamAzimuth(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Elevation ({camElevation}°)
                      </span>
                      <input
                        type="range"
                        min={-80}
                        max={80}
                        step={1}
                        value={camElevation}
                        onChange={(e) => setCamElevation(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Roll ({camRoll}°)</span>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={camRoll}
                        onChange={(e) => setCamRoll(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Distance ({camDistance.toFixed(2)}x)
                      </span>
                      <input
                        type="range"
                        min={0.65}
                        max={1.8}
                        step={0.05}
                        value={camDistance}
                        onChange={(e) => setCamDistance(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                {/* Camera Cuts */}
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">
                      Chuyển góc theo mốc thời gian ({cameraCuts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCameraCuts((prev) =>
                          [
                            ...prev,
                            {
                              startMs: Math.round(timeMs),
                              cameraAngle: "top-down" as CameraAngle,
                              transitionMs: cameraTransitionMs,
                            },
                          ].sort((a, b) => a.startMs - b.startMs)
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Cut @ {Math.round(timeMs)}ms
                    </button>
                  </div>
                  {cameraCuts.map((cut, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-1.5 items-center"
                    >
                      <input
                        type="number"
                        min={0}
                        step={50}
                        value={cut.startMs}
                        onChange={(e) => {
                          const copy = [...cameraCuts];
                          copy[idx] = {
                            ...copy[idx],
                            startMs: Math.max(0, Number(e.target.value) || 0),
                          };
                          setCameraCuts(copy);
                        }}
                        className="col-span-3 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono"
                      />
                      <select
                        value={cut.cameraAngle ?? "front-top-right"}
                        onChange={(e) => {
                          const copy = [...cameraCuts];
                          copy[idx] = {
                            ...copy[idx],
                            cameraAngle: e.target.value as CameraAngle,
                          };
                          setCameraCuts(copy);
                        }}
                        className="col-span-5 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
                      >
                        {CAMERA_ANGLE_OPTIONS.map(([val, lbl]) => (
                          <option key={val} value={val}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        step={50}
                        value={cut.transitionMs ?? cameraTransitionMs}
                        onChange={(e) => {
                          const copy = [...cameraCuts];
                          copy[idx] = {
                            ...copy[idx],
                            transitionMs: Math.max(
                              0,
                              Number(e.target.value) || 0
                            ),
                          };
                          setCameraCuts(copy);
                        }}
                        title="Glide (ms)"
                        className="col-span-3 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCameraCuts(cameraCuts.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Cube Style & Background */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-300">
                    Style khối &amp; Nền
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useCustomStyle}
                      onChange={(e) => setUseCustomStyle(e.target.checked)}
                    />
                    Tùy biến chất liệu / ánh sáng
                  </label>
                </div>

                {useCustomStyle && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                    <label className="space-y-1">
                      <span className="text-slate-400">Ánh sáng</span>
                      <select
                        value={lightingPreset}
                        onChange={(e) =>
                          setLightingPreset(
                            e.target.value as NonNullable<
                              CubeLightingConfig["preset"]
                            >
                          )
                        }
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800"
                      >
                        <option value="studio">Studio</option>
                        <option value="soft">Soft (Dịu)</option>
                        <option value="dramatic">Dramatic</option>
                        <option value="bright">Bright (Sáng)</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Viền sticker ({stickerSize.toFixed(2)})
                      </span>
                      <input
                        type="range"
                        min={0.72}
                        max={0.95}
                        step={0.01}
                        value={stickerSize}
                        onChange={(e) => setStickerSize(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Độ nhám ({stickerRoughness.toFixed(2)})
                      </span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.85}
                        step={0.02}
                        value={stickerRoughness}
                        onChange={(e) =>
                          setStickerRoughness(Number(e.target.value))
                        }
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Clearcoat ({stickerClearcoat.toFixed(2)})
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={stickerClearcoat}
                        onChange={(e) =>
                          setStickerClearcoat(Number(e.target.value))
                        }
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Màu thân khối</span>
                      <input
                        type="color"
                        value={bodyColor}
                        onChange={(e) => setBodyColor(e.target.value)}
                        className="w-full h-8 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer"
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 pt-4 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dropShadow}
                        onChange={(e) => setDropShadow(e.target.checked)}
                      />
                      Bóng đổ dưới khối
                    </label>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={transparentBackground}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setTransparentBackground(checked);
                        if (checked) setFormat("webm");
                      }}
                    />
                    Nền trong suốt (Alpha)
                  </label>
                  {!transparentBackground && (
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <input
                        type="text"
                        value={backgroundColor}
                        onChange={(e) => setBackgroundColor(e.target.value)}
                        placeholder="Màu nền đặc (vd: #0b1120)"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                      />
                      <input
                        type="color"
                        value={
                          backgroundColor.startsWith("#") &&
                          backgroundColor.length === 7
                            ? backgroundColor
                            : "#0b1120"
                        }
                        onChange={(e) => setBackgroundColor(e.target.value)}
                        className="w-9 h-8 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer"
                      />
                      {backgroundColor && (
                        <button
                          type="button"
                          onClick={() => setBackgroundColor("")}
                          className="px-2 py-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: NHỊP & CHỮ */}
          {activeTab === "timing" && (
            <div className="space-y-4 text-xs">
              {/* Speed & Pacing */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="font-semibold text-slate-300 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-indigo-400" /> Tốc độ &amp;
                  Nhịp xoay
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-400">Tốc độ xoay (ms)</span>
                    <input
                      type="number"
                      min={30}
                      max={3000}
                      step={10}
                      value={turnDurationMs}
                      onChange={(e) =>
                        setTurnDurationMs(Number(e.target.value) || 150)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Nghỉ giữa move (ms)</span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      step={10}
                      value={pauseBetweenMovesMs}
                      onChange={(e) =>
                        setPauseBetweenMovesMs(Number(e.target.value) || 0)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Nghỉ giữa phase (ms)</span>
                    <input
                      type="number"
                      min={0}
                      max={3000}
                      step={20}
                      value={pauseBetweenPhasesMs}
                      onChange={(e) =>
                        setPauseBetweenPhasesMs(Number(e.target.value) || 0)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Inspection (ms)</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step={100}
                      value={inspectionMs}
                      onChange={(e) =>
                        setInspectionMs(Number(e.target.value) || 0)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Giữ cuối clip (ms)</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step={100}
                      value={doneHoldMs}
                      onChange={(e) =>
                        setDoneHoldMs(Number(e.target.value) || 0)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Easing</span>
                    <select
                      value={easing}
                      onChange={(e) => setEasing(e.target.value as EasingType)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                    >
                      <option value="cubic-out">Cubic Out (Nhanh gọn)</option>
                      <option value="quart-in-out">Quart In-Out (Mượt)</option>
                      <option value="linear">Linear (Đều)</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Vietnamese Labels */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-300">
                    Overlay chữ tiếng Việt ({labels.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setLabels((prev) => [
                        ...prev,
                        {
                          text: "Xoay mặt R theo chiều kim đồng hồ",
                          atMs: Math.round(timeMs),
                          durationMs: 1800,
                          pos: "bottom",
                          fontSize: 44,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Thêm chữ @{" "}
                    {Math.round(timeMs)}ms
                  </button>
                </div>

                {labels.length === 0 ? (
                  <p className="text-slate-500">
                    Chưa có chữ overlay. Bấm &ldquo;Thêm chữ&rdquo; để chèn chú
                    thích tiếng Việt trực tiếp vào video.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {labels.map((lbl, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-1.5 items-center"
                      >
                        <input
                          type="text"
                          value={lbl.text}
                          onChange={(e) => {
                            const copy = [...labels];
                            copy[idx] = { ...copy[idx], text: e.target.value };
                            setLabels(copy);
                          }}
                          className="col-span-5 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
                        />
                        <input
                          type="number"
                          min={0}
                          step={100}
                          value={lbl.atMs ?? 0}
                          onChange={(e) => {
                            const copy = [...labels];
                            copy[idx] = {
                              ...copy[idx],
                              atMs: Math.max(0, Number(e.target.value) || 0),
                            };
                            setLabels(copy);
                          }}
                          title="Bắt đầu (ms)"
                          className="col-span-2 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono"
                        />
                        <input
                          type="number"
                          min={100}
                          step={100}
                          value={lbl.durationMs ?? 1500}
                          onChange={(e) => {
                            const copy = [...labels];
                            copy[idx] = {
                              ...copy[idx],
                              durationMs: Math.max(
                                100,
                                Number(e.target.value) || 100
                              ),
                            };
                            setLabels(copy);
                          }}
                          title="Thời lượng (ms)"
                          className="col-span-2 px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono"
                        />
                        <select
                          value={lbl.pos ?? "bottom"}
                          onChange={(e) => {
                            const copy = [...labels];
                            copy[idx] = {
                              ...copy[idx],
                              pos: e.target.value as LabelPosition,
                            };
                            setLabels(copy);
                          }}
                          className="col-span-2 px-1.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
                        >
                          {LABEL_POS_OPTIONS.map(([val, name]) => (
                            <option key={val} value={val}>
                              {name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setLabels(labels.filter((_, i) => i !== idx))
                          }
                          className="col-span-1 p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 flex justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* HUD & Motion Toggles */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="font-semibold text-slate-300">
                  HUD &amp; Hiệu ứng chuyển động
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {[
                    [embedOverlays, setEmbedOverlays, "Chèn HUD vào video"],
                    [showPhaseBadge, setShowPhaseBadge, "Phase Badge"],
                    [showMoveTape, setShowMoveTape, "Move Tape"],
                    [showTimer, setShowTimer, "Stackmat Timer"],
                    [idleMotion, setIdleMotion, "Idle Sway"],
                    [showcaseOnDone, setShowcaseOnDone, "Showcase 360° cuối"],
                    [turnShake, setTurnShake, "Rung nhẹ khi xoay"],
                    [enableSound, setEnableSound, "Tiếng xoay từng move"],
                  ].map(([checked, setter, label], idx) => (
                    <label
                      key={idx}
                      className="inline-flex items-center gap-2 p-2 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked as boolean}
                        onChange={(e) =>
                          (setter as (v: boolean) => void)(e.target.checked)
                        }
                      />
                      <span>{label as string}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: XUẤT & SƠ ĐỒ */}
          {activeTab === "export" && (
            <div className="space-y-4 text-xs">
              {/* Video Export Settings */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="font-semibold text-slate-300">
                  Cài đặt xuất Video
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-slate-400">Width</span>
                    <input
                      type="number"
                      min={320}
                      max={3840}
                      value={width}
                      onChange={(e) => setWidth(Number(e.target.value) || 1080)}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Height</span>
                    <input
                      type="number"
                      min={320}
                      max={3840}
                      value={height}
                      onChange={(e) =>
                        setHeight(Number(e.target.value) || 1920)
                      }
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">FPS</span>
                    <input
                      type="number"
                      min={10}
                      max={120}
                      value={fps}
                      onChange={(e) => setFps(Number(e.target.value) || 60)}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Format</span>
                    <select
                      value={format}
                      onChange={(e) =>
                        setFormat(e.target.value as "mp4" | "webm")
                      }
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800"
                    >
                      <option value="mp4">MP4 (H.264)</option>
                      <option value="webm">WebM (VP9 Alpha)</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-emerald-300 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftMode}
                      onChange={(e) => setDraftMode(e.target.checked)}
                    />
                    Draft 480p / 12fps
                  </label>
                  <label className="inline-flex items-center gap-2 text-indigo-300 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAsyncRender}
                      onChange={(e) => setUseAsyncRender(e.target.checked)}
                    />
                    Async Render (Chống 524)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exportMovesJson}
                      onChange={(e) => setExportMovesJson(e.target.checked)}
                    />
                    Xuất kèm .moves.json
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800/80">
                  <label className="space-y-1">
                    <span className="text-slate-400">CRF (0-63)</span>
                    <input
                      type="number"
                      min={0}
                      max={63}
                      value={crfInput}
                      onChange={(e) => setCrfInput(e.target.value)}
                      placeholder="auto"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Bitrate</span>
                    <input
                      type="text"
                      value={bitrateInput}
                      onChange={(e) => setBitrateInput(e.target.value)}
                      placeholder="vd: 2M"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Keyframe (ms)</span>
                    <input
                      type="number"
                      min={100}
                      step={100}
                      value={keyframeIntervalInput}
                      onChange={(e) => setKeyframeIntervalInput(e.target.value)}
                      placeholder="vd: 500"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Tên file</span>
                    <input
                      type="text"
                      value={outputName}
                      onChange={(e) => setOutputName(e.target.value)}
                      placeholder="auto"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                    />
                  </label>
                </div>
              </div>

              {/* 2D Unfolded Net & Case Diagram Library */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <LayoutGrid className="w-4 h-4 text-emerald-400" />
                    Ảnh Trải phẳng 2D &amp; Sơ đồ các trường hợp
                  </span>
                  <div className="inline-flex gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewMode("net")}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                        previewMode === "net"
                          ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      Xem Trải phẳng
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode("top-down")}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                        previewMode === "top-down"
                          ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      Xem Sơ đồ Case
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={diagramTitle}
                    onChange={(e) => setDiagramTitle(e.target.value)}
                    placeholder="Tiêu đề ảnh (vd: OLL 27 — Sune)"
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800"
                  />
                  <input
                    type="text"
                    value={diagramSubtitle}
                    onChange={(e) => setDiagramSubtitle(e.target.value)}
                    placeholder="Công thức phụ (vd: R U R' U R U2 R')"
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={diagramShowLabels}
                    onChange={(e) => setDiagramShowLabels(e.target.checked)}
                  />
                  Hiện tên 6 mặt (U / D / F / B / R / L) trên ảnh trải phẳng
                </label>

                {/* Built-in Case Library */}
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-slate-400 font-medium">
                      Thư viện Case có sẵn (bấm để xem &amp; tải ảnh)
                    </span>
                    <div className="inline-flex gap-1">
                      {(["ALL", "OLL", "PLL", "F2L", "CROSS"] as const).map(
                        (cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setCaseFilter(cat)}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                              caseFilter === cat
                                ? "bg-indigo-600 text-white"
                                : "bg-slate-950 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {cat === "ALL" ? "Tất cả" : cat}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                    {filteredCases.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          applyCasePreset(c);
                          setPreviewMode(c.recommendedDiagram);
                        }}
                        className="p-2 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-indigo-500/50 text-left transition cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-200 truncate">
                            {c.name}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 shrink-0">
                            {c.category}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                          {c.solutionMoves}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Async Progress / Result / Error */}
          {isRendering && renderJobProgress && (
            <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-400/40 text-indigo-100 text-xs space-y-2">
              <div className="flex items-center justify-between font-medium">
                <span>
                  Async Job{" "}
                  <code className="text-indigo-300">
                    {renderJobProgress.jobId}
                  </code>{" "}
                  — {renderJobProgress.status}
                </span>
                <span className="font-mono">
                  {renderJobProgress.currentFrame} /{" "}
                  {renderJobProgress.totalFrames} frames (
                  {Math.round(renderJobProgress.progress * 100)}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden">
                <div
                  className="h-full bg-indigo-500 transition-all duration-300"
                  style={{
                    width: `${Math.max(4, Math.round(renderJobProgress.progress * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {renderError && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs">
              <strong>Render failed:</strong> {renderError}
            </div>
          )}

          {renderResult && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {renderResult.kind === "image"
                  ? "Xuất ảnh 3D thành công!"
                  : "Xuất video thành công!"}
              </div>
              <div className="font-mono text-[11px] break-all text-emerald-100/80">
                {renderResult.outputPath}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {renderResult.downloadUrl && (
                  <a
                    href={`${renderResult.downloadUrl}&download=1`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 font-semibold text-emerald-100"
                  >
                    Tải {renderResult.kind === "image" ? "Ảnh" : "Video"}
                  </a>
                )}
                {renderResult.movesJsonDownloadUrl && (
                  <a
                    href={`${renderResult.movesJsonDownloadUrl}&download=1`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 font-semibold text-indigo-100"
                  >
                    Tải .moves.json
                  </a>
                )}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Sticky Preview (3D Live / 2D Unfolded Net / Case Diagram) */}
        <section className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 flex flex-col items-center gap-3.5">
            {/* Preview Mode Switcher */}
            <div className="w-full grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setPreviewMode("3d")}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  previewMode === "3d"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Box className="w-3.5 h-3.5" /> 3D Live
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode("net")}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  previewMode === "net"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Trải phẳng 2D
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode("top-down")}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  previewMode === "top-down"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Grid2x2 className="w-3.5 h-3.5" /> Sơ đồ Case
              </button>
            </div>

            {/* Preview Viewport */}
            {previewMode === "3d" ? (
              <div
                className={`relative rounded-2xl overflow-hidden shadow-2xl border border-slate-700/80 ${
                  transparentBackground ? "checkerboard-bg" : "bg-slate-950"
                }`}
                style={{
                  width: `${previewBoxW}px`,
                  height: `${previewBoxH}px`,
                }}
              >
                <div
                  style={{
                    width: `${width}px`,
                    height: `${height}px`,
                    transform: `scale(${previewScale})`,
                    transformOrigin: "top left",
                  }}
                >
                  <RubikStage
                    frameState={frameState}
                    width={width}
                    height={height}
                    zoom={zoom}
                    cameraAngle={cameraAngle}
                    dimOpacity={dimOpacity}
                    highlightLayer={highlightLayer}
                    turnArrow={turnArrow}
                    cubeStyle={resolvedCubeStyle}
                    backgroundColor={backgroundColor.trim() || undefined}
                    idleMotion={idleMotion}
                    showcaseOnDone={showcaseOnDone}
                    turnShake={turnShake}
                    overlays={{
                      showPhaseBadge: embedOverlays && showPhaseBadge,
                      showMoveTape: embedOverlays && showMoveTape,
                      showTimer: embedOverlays && showTimer,
                      transparentBackground,
                      labels: labels.length > 0 ? labels : undefined,
                    }}
                  />
                </div>
              </div>
            ) : (
              <CubeDiagramPreview
                cubeState={frameState.baseState}
                kind={previewMode}
                spotlight={frameState.spotlight}
                dimOpacity={dimOpacity}
                bodyColor={useCustomStyle ? bodyColor : undefined}
                backgroundColor={backgroundColor.trim() || undefined}
                transparentBackground={transparentBackground}
                showFaceLabels={diagramShowLabels}
                title={diagramTitle}
                subtitle={diagramSubtitle}
                fileNameBase={
                  outputName.trim() ||
                  (previewMode === "net" ? "rubik-net" : "rubik-case")
                }
              />
            )}

            {/* Playback & Scrubber Bar */}
            <div className="w-full space-y-2">
              <input
                type="range"
                min={0}
                max={Math.max(1, safePlan.totalDurationMs)}
                value={Math.round(timeMs)}
                onChange={(e) => {
                  setIsPlaying(false);
                  setTimeMs(Number(e.target.value));
                }}
                className="w-full accent-indigo-500 cursor-pointer"
              />

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (timeMs >= safePlan.totalDurationMs) setTimeMs(0);
                      setIsPlaying((p) => !p);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Play
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setTimeMs(0);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  {previewMode === "3d" && (
                    <button
                      type="button"
                      onClick={() => void handleExportImage()}
                      disabled={isExportingImage || !validation.ok}
                      title="Chụp ảnh 3D PNG tại frame hiện tại"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 disabled:opacity-50 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {isExportingImage ? "..." : "PNG 3D"}
                    </button>
                  )}
                </div>

                <div className="text-xs font-mono text-slate-400">
                  {formatStackmatTime(timeMs)} /{" "}
                  {formatStackmatTime(safePlan.totalDurationMs)}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <ExportsModal
        open={exportsModalOpen}
        onClose={() => setExportsModalOpen(false)}
      />

      <McpConnectModal
        open={mcpModalOpen}
        onClose={() => setMcpModalOpen(false)}
      />
    </div>
  );
};
