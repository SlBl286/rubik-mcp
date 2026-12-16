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
} from "lucide-react";
import { playMoveSound } from "@/lib/rubik/sound";
import { RubikStage, formatStackmatTime } from "@/components/cube";
import type { AuthenticatedUser } from "./LoginScreen";
import { ExportsModal } from "./ExportsModal";
import { McpConnectModal } from "./McpConnectModal";
import {
  CAMERA_ANGLE_LABELS,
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
  type EasingType,
  type PhaseInput,
  type RenderJobConfig,
  type SpotlightPreset,
} from "@/lib/rubik";

const CAMERA_ANGLE_OPTIONS = Object.entries(CAMERA_ANGLE_LABELS) as [
  CameraAngle,
  string,
][];

const SPOTLIGHT_OPTIONS = Object.entries(SPOTLIGHT_LABELS) as [
  SpotlightPreset,
  string,
][];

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
  const [mcpModalOpen, setMcpModalOpen] = useState<boolean>(false);
  const [exportsModalOpen, setExportsModalOpen] = useState<boolean>(false);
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

  const [width, setWidth] = useState<number>(1080);
  const [height, setHeight] = useState<number>(1920);
  const [zoom, setZoom] = useState<number>(1);
  const [cameraAngle, setCameraAngle] =
    useState<CameraAngle>("front-top-right");
  const [spotlight, setSpotlight] = useState<SpotlightPreset>("none");
  const [cameraCuts, setCameraCuts] = useState<CameraCut[]>([]);
  const [cameraTransitionMs, setCameraTransitionMs] = useState<number>(320);
  const [idleMotion, setIdleMotion] = useState<boolean>(true);
  const [showcaseOnDone, setShowcaseOnDone] = useState<boolean>(true);
  const [turnShake, setTurnShake] = useState<boolean>(true);
  const [enableSound, setEnableSound] = useState<boolean>(true);
  const [fps, setFps] = useState<number>(60);
  const [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [turnDurationMs, setTurnDurationMs] = useState<number>(145);
  const [pauseBetweenMovesMs, setPauseBetweenMovesMs] = useState<number>(15);
  const [pauseBetweenPhasesMs, setPauseBetweenPhasesMs] = useState<number>(180);
  const [inspectionMs, setInspectionMs] = useState<number>(700);
  const [doneHoldMs, setDoneHoldMs] = useState<number>(2400);
  const [easing, setEasing] = useState<EasingType>("cubic-out");
  const [showPhaseBadge, setShowPhaseBadge] = useState<boolean>(true);
  const [showMoveTape, setShowMoveTape] = useState<boolean>(true);
  const [showTimer, setShowTimer] = useState<boolean>(true);
  const [embedOverlays, setEmbedOverlays] = useState<boolean>(true);
  const [exportMovesJson, setExportMovesJson] = useState<boolean>(false);
  const [transparentBackground, setTransparentBackground] =
    useState<boolean>(false);
  const [outputName, setOutputName] = useState<string>("");

  const [timeMs, setTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [isExportingImage, setIsExportingImage] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<RenderResultState | null>(
    null
  );
  const [ffmpegStatus, setFfmpegStatus] = useState<{
    checked: boolean;
    available: boolean;
    message?: string;
  }>({ checked: false, available: true });

  // Check ffmpeg availability on load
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

  // Validate moves & build timeline safely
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

  const activeConfig: RenderJobConfig = useMemo(
    () =>
      resolveRenderConfig({
        preset: presetId,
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
        spotlight,
        cameraCuts: cameraCuts.length > 0 ? cameraCuts : undefined,
        cameraTransitionMs,
        idleMotion,
        showcaseOnDone,
        turnShake,
        enableSound,
        fps,
        format,
        turnDurationMs,
        pauseBetweenMovesMs,
        pauseBetweenPhasesMs,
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
      spotlight,
      cameraCuts,
      cameraTransitionMs,
      idleMotion,
      showcaseOnDone,
      turnShake,
      enableSound,
      fps,
      format,
      turnDurationMs,
      pauseBetweenMovesMs,
      pauseBetweenPhasesMs,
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

  const fallbackPlan = useMemo(
    () => buildTimelinePlan({ moves: "" }),
    []
  );
  const safePlan = plan ?? fallbackPlan;

  // Clamp timeMs when timeline changes
  useEffect(() => {
    setTimeMs((prev) => Math.min(prev, safePlan.totalDurationMs));
  }, [safePlan.totalDurationMs]);

  // Smooth preview playback loop
  const lastTickRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPlaying) {
      lastTickRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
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

  // Trigger speedcube click audio on each move transition during live preview playback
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

  // Preview scaling so 1080x1920 or 1920x1080 fits cleanly in the studio viewport
  const isPortrait = height >= width;
  const previewMaxH = 660;
  const previewMaxW = 540;
  const previewScale = Math.min(previewMaxW / width, previewMaxH / height);
  const previewBoxW = Math.round(width * previewScale);
  const previewBoxH = Math.round(height * previewScale);

  const handleRenderVideo = async () => {
    if (!validation.ok) return;
    setIsRendering(true);
    setRenderError(null);
    setRenderResult(null);

    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(activeConfig),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Render failed");
      }
      setRenderResult({ kind: "video", ...data });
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
      if (!res.ok) {
        throw new Error(data.error || "Image export failed");
      }
      setRenderResult({ kind: "image", ...data });
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExportingImage(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                Rubik 3x3 Animation Studio
              </h1>
              <p className="text-xs text-slate-400">
                Deterministic Playwright + FFmpeg Video Renderer &amp; Bun MCP Server
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="hidden xl:flex items-center gap-2 text-xs px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
              <span>{width}×{height}</span>
              <span className="text-slate-600">•</span>
              <span>{fps} fps</span>
              <span className="text-slate-600">•</span>
              <span className="uppercase">{activeConfig.format}</span>
            </div>

            <button
              onClick={() => setExportsModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-sm transition cursor-pointer"
              title="Xem các file video, ảnh, JSON đã xuất"
            >
              <FolderOpen className="w-4 h-4 text-indigo-300" />
              File đã xuất
            </button>

            <button
              onClick={() => setMcpModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 font-semibold text-sm transition cursor-pointer"
              title="Xem cấu hình kết nối MCP & lịch sử SQLite"
            >
              <Plug className="w-4 h-4" />
              Kết nối MCP
            </button>

            <button
              onClick={handleExportImage}
              disabled={!validation.ok || isRendering || isExportingImage}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-sm transition cursor-pointer"
              title="Export current preview frame as PNG"
            >
              <Camera className="w-4 h-4" />
              {isExportingImage ? "Saving PNG..." : "Export Image"}
            </button>

            <button
              onClick={handleRenderVideo}
              disabled={
                !validation.ok ||
                isRendering ||
                isExportingImage ||
                !ffmpegStatus.available
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-sm transition cursor-pointer"
            >
              <Film className="w-4 h-4" />
              {isRendering ? "Rendering Video..." : "Export Video"}
            </button>

            {user && onLogout && (
              <div className="flex items-center gap-1.5 pl-1 border-l border-slate-800">
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 font-mono">
                  <User className="w-3.5 h-3.5 text-indigo-400" />
                  {user.username}
                </span>
                <button
                  onClick={onLogout}
                  className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-rose-300 transition cursor-pointer"
                  title="Đăng xuất"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* FFmpeg Warning */}
      {ffmpegStatus.checked && !ffmpegStatus.available && (
        <div className="max-w-7xl mx-auto px-6 pt-4">
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-sm flex items-start gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">FFmpeg is not detected on PATH</p>
              <p className="text-amber-200/80 mt-1">{ffmpegStatus.message}</p>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Controls */}
        <section className="lg:col-span-7 space-y-5">
          {/* Presets & Aspect Ratio */}
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-400" />
                Presets &amp; Canvas
              </h2>
              <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
                <button
                  onClick={() => {
                    setWidth(1080);
                    setHeight(1920);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    isPortrait
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  9:16 (1080×1920)
                </button>
                <button
                  onClick={() => {
                    setWidth(1920);
                    setHeight(1080);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    !isPortrait
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  16:9 (1920×1080)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {RUBIK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => applyPreset(preset.id)}
                  className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                    presetId === preset.id
                      ? "bg-indigo-500/15 border-indigo-400/60 text-white"
                      : "bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-xs font-bold">{preset.name}</div>
                  <div className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    {preset.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Moves & Phases */}
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" />
                Algorithm &amp; Phases (WCA Notation)
              </h2>

              <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
                <button
                  onClick={() => setMode("phases")}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    mode === "phases"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Multi-Phase
                </button>
                <button
                  onClick={() => setMode("single")}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    mode === "single"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Single Moves
                </button>
                <button
                  onClick={() => setMode("idle")}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    mode === "idle"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Idle Clip
                </button>
              </div>
            </div>

            {/* Setup / Scramble */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-400">
                  Setup / Scramble Moves (applied before{" "}
                  {mode === "idle" ? "idle clip" : "solve"})
                </label>
                {mode !== "idle" && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={animateScramble}
                      onChange={(e) => setAnimateScramble(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950"
                    />
                    Animate SCRAMBLE phase
                  </label>
                )}
              </div>
              <input
                type="text"
                value={setupMoves}
                onChange={(e) => setSetupMoves(e.target.value)}
                placeholder="Leave blank for solved cube, or enter scramble..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {mode === "phases" ? (
              <div className="space-y-2.5">
                {phases.map((phase, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center"
                  >
                    <input
                      type="text"
                      value={phase.label}
                      onChange={(e) => {
                        const copy = [...phases];
                        copy[idx] = { ...copy[idx], label: e.target.value };
                        setPhases(copy);
                      }}
                      placeholder="Phase label"
                      className="col-span-3 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold uppercase tracking-wide text-indigo-200 focus:outline-none focus:border-indigo-500"
                    />
                    <input
                      type="text"
                      value={phase.moves}
                      onChange={(e) => {
                        const copy = [...phases];
                        copy[idx] = { ...copy[idx], moves: e.target.value };
                        setPhases(copy);
                      }}
                      placeholder="R U R' U'"
                      className="col-span-4 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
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
                      title="Camera angle for this phase"
                      className="col-span-2 px-1.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300"
                    >
                      <option value="">Default Cam</option>
                      {CAMERA_ANGLE_OPTIONS.map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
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
                      title="Spotlight mask for this phase"
                      className="col-span-2 px-1.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-amber-200"
                    >
                      <option value="">Global Mask</option>
                      {SPOTLIGHT_OPTIONS.map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() =>
                        setPhases(phases.filter((_, i) => i !== idx))
                      }
                      disabled={phases.length <= 1}
                      className="col-span-1 p-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                      title="Remove phase"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                <button
                  onClick={() =>
                    setPhases([...phases, { label: "PHASE", moves: "R U R' U'" }])
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Phase
                </button>
              </div>
            ) : mode === "single" ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-400">
                  Solve Moves
                </label>
                <textarea
                  rows={3}
                  value={singleMoves}
                  onChange={(e) => setSingleMoves(e.target.value)}
                  placeholder="R U R' U' R' F R2 U' R' U' R U R' F'"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Idle Duration (ms)</span>
                  <input
                    type="number"
                    min={500}
                    max={60000}
                    step={250}
                    value={idleDurationMs}
                    onChange={(e) =>
                      setIdleDurationMs(Number(e.target.value) || 3000)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Idle Badge Label</span>
                  <input
                    type="text"
                    value={idleLabel}
                    onChange={(e) => setIdleLabel(e.target.value)}
                    placeholder="IDLE"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-semibold uppercase"
                  />
                </label>
              </div>
            )}

            {/* Validation Status */}
            {validation.ok ? (
              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Valid WCA notation • {safePlan.totalSolveMoves} solve moves •{" "}
                  {(safePlan.totalDurationMs / 1000).toFixed(2)}s total
                </span>
                <span className="font-semibold">
                  {endsSolved ? "Ends SOLVED" : "Ends Unsolved"}
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-xs px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{validation.error}</span>
              </div>
            )}
          </div>

          {/* Timing & Overlay Settings */}
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Timing, Overlays &amp; Export
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Turn Speed (ms)</span>
                <input
                  type="number"
                  min={40}
                  max={2000}
                  value={turnDurationMs}
                  onChange={(e) => setTurnDurationMs(Number(e.target.value) || 150)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">Move Pause (ms)</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={pauseBetweenMovesMs}
                  onChange={(e) => setPauseBetweenMovesMs(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">Phase Pause (ms)</span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={pauseBetweenPhasesMs}
                  onChange={(e) => setPauseBetweenPhasesMs(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">Inspection (ms)</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={inspectionMs}
                  onChange={(e) => setInspectionMs(Number(e.target.value) || 0)}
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
                  <option value="cubic-out">cubic-out</option>
                  <option value="quart-in-out">quart-in-out</option>
                  <option value="linear">linear</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">FPS / Format</span>
                <div className="flex gap-1.5">
                  <select
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                    className="w-1/2 px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono"
                  >
                    <option value={30}>30</option>
                    <option value={60}>60</option>
                  </select>
                  <select
                    value={activeConfig.format}
                    onChange={(e) =>
                      setFormat(e.target.value as "mp4" | "webm")
                    }
                    className="w-1/2 px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 uppercase"
                  >
                    <option value="mp4" disabled={transparentBackground}>
                      mp4
                    </option>
                    <option value="webm">webm</option>
                  </select>
                </div>
              </label>
            </div>

            {/* Camera Angle, Spotlight Mask & Cube Zoom */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1 items-end">
              <label className="space-y-1">
                <span className="text-slate-400">Camera Angle</span>
                <select
                  value={cameraAngle}
                  onChange={(e) =>
                    setCameraAngle(e.target.value as CameraAngle)
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                >
                  <option value="front-top-right">
                    Front / Top / Right (Default)
                  </option>
                  <option value="front-top-left">Front / Top / Left</option>
                  <option value="front-bottom-right">
                    Front / Bottom / Right (Trước / Dưới / Phải)
                  </option>
                  <option value="top-down">Top-Down (Trên xuống)</option>
                  <option value="bottom-up">Bottom-Up (Dưới lên)</option>
                  <option value="back">Back View (Phía sau)</option>
                  <option value="front">Front Straight (Chính diện)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-400">Spotlight / Mask</span>
                <select
                  value={spotlight}
                  onChange={(e) =>
                    setSpotlight(e.target.value as SpotlightPreset)
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-amber-100"
                >
                  {SPOTLIGHT_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    Cube Zoom (
                    <span className="font-mono text-slate-200">
                      {zoom.toFixed(2)}x
                    </span>
                    )
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="text-[11px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                  >
                    Reset 1.00x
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

            {/* Camera Keyframes / Cuts (by timestamp ms) */}
            <div className="space-y-2 pt-2 border-t border-slate-800/80 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-300">
                  Camera Cuts / Keyframes (Chỉnh góc theo mốc ms)
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                    Glide (ms)
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      step={50}
                      value={cameraTransitionMs}
                      onChange={(e) =>
                        setCameraTransitionMs(Number(e.target.value) || 0)
                      }
                      className="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 font-mono text-slate-200"
                    />
                  </label>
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/30 font-medium cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Cut @ {Math.round(timeMs)}ms
                  </button>
                </div>
              </div>

              {cameraCuts.length > 0 && (
                <div className="space-y-1.5">
                  {cameraCuts.map((cut, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center"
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
                        title="Start time (ms)"
                        className="col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono"
                      />
                      <select
                        value={cut.cameraAngle}
                        onChange={(e) => {
                          const copy = [...cameraCuts];
                          copy[idx] = {
                            ...copy[idx],
                            cameraAngle: e.target.value as CameraAngle,
                          };
                          setCameraCuts(copy);
                        }}
                        className="col-span-5 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800"
                      >
                        {CAMERA_ANGLE_OPTIONS.map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={2000}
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
                        title="Transition glide duration (ms, 0 = hard cut)"
                        className="col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCameraCuts(cameraCuts.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 flex items-center justify-center cursor-pointer"
                        title="Remove cut"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Motion & Overlay toggles */}
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={idleMotion}
                  onChange={(e) => setIdleMotion(e.target.checked)}
                />
                Idle Sway (Xoay nhẹ trái/phải)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showcaseOnDone}
                  onChange={(e) => setShowcaseOnDone(e.target.checked)}
                />
                Showcase 360° on Done
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={turnShake}
                  onChange={(e) => setTurnShake(e.target.checked)}
                />
                Rung nhẹ khi xoay
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableSound}
                  onChange={(e) => setEnableSound(e.target.checked)}
                />
                Tiếng xoay từng move
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPhaseBadge}
                  onChange={(e) => setShowPhaseBadge(e.target.checked)}
                />
                Phase Badge
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showMoveTape}
                  onChange={(e) => setShowMoveTape(e.target.checked)}
                />
                Move Tape
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTimer}
                  onChange={(e) => setShowTimer(e.target.checked)}
                />
                Stackmat Timer
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={embedOverlays}
                  onChange={(e) => setEmbedOverlays(e.target.checked)}
                />
                Chèn overlay vào video
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportMovesJson}
                  onChange={(e) => setExportMovesJson(e.target.checked)}
                />
                Xuất kèm .moves.json
              </label>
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
                Transparent Background (.webm)
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">
                Output Filename (optional, saved in ./outputs/)
              </span>
              <input
                type="text"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                placeholder="e.g. t-perm-shorts"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono text-sm"
              />
            </label>
          </div>

          {/* Render Result / Error */}
          {renderError && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-sm">
              <strong>Render failed:</strong> {renderError}
            </div>
          )}

          {renderResult && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-sm space-y-1">
              <div className="font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                {renderResult.kind === "image"
                  ? "Image exported successfully!"
                  : "Video exported successfully!"}
              </div>
              <div className="font-mono text-xs break-all text-emerald-100/90">
                {renderResult.outputPath}
              </div>
              {renderResult.movesJsonPath && (
                <div className="font-mono text-xs break-all text-indigo-200/90">
                  JSON: {renderResult.movesJsonPath}
                </div>
              )}
              {(renderResult.downloadUrl || renderResult.movesJsonDownloadUrl) && (
                <div className="flex flex-wrap gap-2 pt-1.5">
                  {renderResult.downloadUrl && (
                    <a
                      href={`${renderResult.downloadUrl}&download=1`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-semibold text-emerald-100"
                    >
                      Tải {renderResult.kind === "image" ? "Ảnh" : "Video"}
                    </a>
                  )}
                  {renderResult.movesJsonDownloadUrl && (
                    <a
                      href={`${renderResult.movesJsonDownloadUrl}&download=1`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-xs font-semibold text-indigo-100"
                    >
                      Tải .moves.json
                    </a>
                  )}
                </div>
              )}
              <div className="text-xs text-emerald-200/80">
                {renderResult.kind === "image" ? (
                  <>
                    {renderResult.width}×{renderResult.height} • frame @{" "}
                    {Math.round(renderResult.timeMs ?? 0)}ms ({renderResult.format})
                  </>
                ) : (
                  <>
                    {renderResult.width}×{renderResult.height} •{" "}
                    {renderResult.fps} fps • {renderResult.frameCount} frames •{" "}
                    {((renderResult.durationMs ?? 0) / 1000).toFixed(2)}s (
                    {renderResult.format})
                  </>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Live Deterministic Preview */}
        <section className="lg:col-span-5 flex flex-col items-center space-y-4">
          <div className="w-full p-4 rounded-2xl bg-slate-900/70 border border-slate-800 flex flex-col items-center gap-4">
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
                  idleMotion={idleMotion}
                  showcaseOnDone={showcaseOnDone}
                  turnShake={turnShake}
                  overlays={{
                    showPhaseBadge: embedOverlays && showPhaseBadge,
                    showMoveTape: embedOverlays && showMoveTape,
                    showTimer: embedOverlays && showTimer,
                    transparentBackground,
                  }}
                />
              </div>
            </div>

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

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      if (timeMs >= safePlan.totalDurationMs) {
                        setTimeMs(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold cursor-pointer"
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
                    onClick={() => {
                      setIsPlaying(false);
                      setTimeMs(0);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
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
