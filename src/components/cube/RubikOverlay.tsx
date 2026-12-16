"use client";

import React from "react";
import type {
  LabelPosition,
  OverlayLabel,
  RenderOverlayOptions,
  TimelineFrameState,
} from "@/lib/rubik";

export interface RubikOverlayProps {
  frameState: TimelineFrameState;
  width: number;
  height: number;
  overlays: RenderOverlayOptions;
}

export function formatStackmatTime(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalCentis = Math.floor(clamped / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);

  const cc = String(centis).padStart(2, "0");
  if (minutes > 0) {
    const ss = String(seconds).padStart(2, "0");
    return `${minutes}:${ss}.${cc}`;
  }
  return `${seconds}.${cc}`;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

function getLabelPositionStyle(
  pos: LabelPosition,
  scale: number,
  isPortrait: boolean
): React.CSSProperties {
  const padY = Math.round((isPortrait ? 130 : 72) * scale);
  const padX = Math.round(54 * scale);

  switch (pos) {
    case "top":
      return { top: `${padY}px`, left: "50%", transform: "translateX(-50%)", textAlign: "center" };
    case "top-left":
      return { top: `${padY}px`, left: `${padX}px`, textAlign: "left" };
    case "top-right":
      return { top: `${padY}px`, right: `${padX}px`, textAlign: "right" };
    case "center":
      return { top: "50%", left: "50%", transform: "translate(-50%, -50%)", textAlign: "center" };
    case "bottom-left":
      return { bottom: `${padY}px`, left: `${padX}px`, textAlign: "left" };
    case "bottom-right":
      return { bottom: `${padY}px`, right: `${padX}px`, textAlign: "right" };
    case "bottom":
    default:
      return { bottom: `${padY}px`, left: "50%", transform: "translateX(-50%)", textAlign: "center" };
  }
}

function computeLabelOpacity(label: OverlayLabel, timeMs: number): number {
  const start = label.atMs ?? 0;
  const end =
    typeof label.durationMs === "number"
      ? start + Math.max(0, label.durationMs)
      : Number.POSITIVE_INFINITY;

  if (timeMs < start || timeMs > end) return 0;

  const fade = Math.max(0, label.fadeMs ?? 150);
  if (fade === 0) return 1;

  const fadeIn = Math.min(1, (timeMs - start) / fade);
  const fadeOut =
    Number.isFinite(end) ? Math.min(1, (end - timeMs) / fade) : 1;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

export const RubikOverlay: React.FC<RubikOverlayProps> = ({
  frameState,
  width,
  height,
  overlays,
}) => {
  const isPortrait = height >= width;
  const scale = isPortrait ? width / 1080 : height / 1080;

  // Multi-row centered move layout matching speedcubing Shorts format (6 per row on portrait, 10 on landscape)
  const movesPerRow = isPortrait ? 6 : 10;
  const maxVisibleRows = isPortrait ? 3 : 2;
  const maxMovesPerPage = movesPerRow * maxVisibleRows;

  const moves = frameState.phaseMoves;
  const focusIdx =
    frameState.activeMoveIndexInPhase >= 0
      ? frameState.activeMoveIndexInPhase
      : Math.max(0, frameState.completedMovesInPhase - 1);

  const pageIndex =
    moves.length > maxMovesPerPage
      ? Math.floor(focusIdx / maxMovesPerPage)
      : 0;
  const pageStart = pageIndex * maxMovesPerPage;
  const visibleMoves = moves.slice(pageStart, pageStart + maxMovesPerPage);
  const moveRows = chunkArray(visibleMoves, movesPerRow);

  const timerDotColor = frameState.timerRunning
    ? "#22c55e"
    : frameState.phaseKind === "DONE"
      ? "#10b981"
      : frameState.phaseKind === "INSPECTION"
        ? "#f59e0b"
        : "#475569";

  const contentMaxWidth = Math.round((isPortrait ? 960 : 1280) * scale);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: `${Math.round((isPortrait ? 44 : 28) * scale)}px ${Math.round(
          54 * scale
        )}px ${Math.round((isPortrait ? 64 : 36) * scale)}px`,
        fontFamily:
          '"Be Vietnam Pro", "Noto Sans", "Segoe UI", Roboto, "DejaVu Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      {/* Top HUD: Minimalist Header + Divider + Multi-Row Move Grid */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          width: "100%",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: `${contentMaxWidth}px`,
            display: "flex",
            flexDirection: "column",
            gap: `${Math.round(14 * scale)}px`,
          }}
        >
          {overlays.showPhaseBadge && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: `${Math.round(12 * scale)}px`,
                width: "100%",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  width: "100%",
                  padding: `0 ${Math.round(6 * scale)}px`,
                }}
              >
                <span
                  style={{
                    color: "#f8fafc",
                    fontSize: `${Math.round((isPortrait ? 34 : 28) * scale)}px`,
                    fontWeight: 800,
                    letterSpacing: "0.28em",
                    textTransform: "uppercase",
                    lineHeight: 1,
                    textShadow: "0 3px 12px rgba(0, 0, 0, 0.5)",
                  }}
                >
                  {frameState.phaseLabel}
                </span>

                {frameState.totalSteps > 0 && (
                  <span
                    style={{
                      color: "#f8fafc",
                      fontSize: `${Math.round((isPortrait ? 34 : 28) * scale)}px`,
                      fontWeight: 800,
                      fontVariantNumeric: "tabular-nums",
                      letterSpacing: "0.06em",
                      lineHeight: 1,
                      textShadow: "0 3px 12px rgba(0, 0, 0, 0.5)",
                    }}
                  >
                    {frameState.stepIndex} / {frameState.totalSteps}
                  </span>
                )}
              </div>

              {/* Thin sleek divider line */}
              <div
                style={{
                  width: "100%",
                  height: `${Math.max(2, Math.round(3 * scale))}px`,
                  borderRadius: "999px",
                  background:
                    "linear-gradient(90deg, rgba(203, 213, 225, 0.55) 0%, rgba(203, 213, 225, 0.42) 100%)",
                  boxShadow: "0 2px 8px rgba(0, 0, 0, 0.35)",
                }}
              />
            </div>
          )}

          {overlays.showMoveTape && moveRows.length > 0 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: `${Math.round((isPortrait ? 16 : 12) * scale)}px`,
                paddingTop: `${Math.round(4 * scale)}px`,
                width: "100%",
              }}
            >
              {moveRows.map((row, rowIdx) => (
                <div
                  key={rowIdx}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "center",
                    gap: `${Math.round((isPortrait ? 20 : 18) * scale)}px`,
                    width: "100%",
                  }}
                >
                  {row.map((token, colIdx) => {
                    const absoluteIdx =
                      pageStart + rowIdx * movesPerRow + colIdx;
                    const isActive =
                      absoluteIdx === frameState.activeMoveIndexInPhase;
                    const isCompleted =
                      frameState.activeMoveIndexInPhase >= 0
                        ? absoluteIdx < frameState.activeMoveIndexInPhase
                        : absoluteIdx < frameState.completedMovesInPhase;
                    const isHighlighted = isActive || isCompleted;

                    return (
                      <div
                        key={`${absoluteIdx}-${token}`}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          minWidth: `${Math.round((isPortrait ? 116 : 86) * scale)}px`,
                        }}
                      >
                        <span
                          style={{
                            fontSize: `${Math.round(
                              (isPortrait ? 62 : 46) * scale
                            )}px`,
                            fontWeight: 800,
                            lineHeight: 1.05,
                            letterSpacing: "0.01em",
                            color: isHighlighted
                              ? "#ffffff"
                              : "rgba(162, 189, 206, 0.62)",
                            textShadow: isHighlighted
                              ? "0 4px 16px rgba(0, 0, 0, 0.55)"
                              : "0 2px 8px rgba(0, 0, 0, 0.35)",
                          }}
                        >
                          {token}
                        </span>

                        {/* Crisp white underline under the currently executing move */}
                        <div
                          style={{
                            marginTop: `${Math.round(8 * scale)}px`,
                            height: `${Math.max(3, Math.round(5 * scale))}px`,
                            width: isActive
                              ? `${Math.round((isPortrait ? 72 : 54) * scale)}px`
                              : "0px",
                            borderRadius: "999px",
                            backgroundColor: "#ffffff",
                            boxShadow: isActive
                              ? "0 0 12px rgba(255, 255, 255, 0.75)"
                              : "none",
                            opacity: isActive ? 1 : 0,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom HUD: Stackmat Timer */}
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        {overlays.showTimer && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: `${Math.round(40 * scale)}px`,
              padding: `${Math.round(24 * scale)}px ${Math.round(44 * scale)}px`,
              borderRadius: `${Math.round(32 * scale)}px`,
              background:
                "linear-gradient(180deg, rgba(15, 23, 42, 0.88) 0%, rgba(2, 6, 23, 0.94) 100%)",
              border: `${Math.max(1, Math.round(2 * scale))}px solid ${
                frameState.phaseKind === "DONE"
                  ? "rgba(16, 185, 129, 0.65)"
                  : "rgba(148, 163, 184, 0.24)"
              }`,
              boxShadow:
                frameState.phaseKind === "DONE"
                  ? "0 20px 50px rgba(16, 185, 129, 0.25)"
                  : "0 20px 50px rgba(0, 0, 0, 0.55)",
              minWidth: `${Math.round((isPortrait ? 520 : 420) * scale)}px`,
            }}
          >
            {/* Left Stackmat Sensor Dot */}
            <div
              style={{
                width: `${Math.round(20 * scale)}px`,
                height: `${Math.round(20 * scale)}px`,
                borderRadius: "50%",
                backgroundColor: timerDotColor,
                boxShadow: `0 0 ${Math.round(16 * scale)}px ${timerDotColor}`,
              }}
            />

            {/* Digital Readout */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <span
                style={{
                  fontSize: `${Math.round((isPortrait ? 86 : 68) * scale)}px`,
                  fontWeight: 800,
                  fontFamily:
                    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontVariantNumeric: "tabular-nums",
                  letterSpacing: "0.02em",
                  lineHeight: 1,
                  color:
                    frameState.phaseKind === "DONE"
                      ? "#34d399"
                      : frameState.timerRunning
                        ? "#f8fafc"
                        : "#cbd5e1",
                  textShadow:
                    frameState.phaseKind === "DONE"
                      ? "0 0 28px rgba(52, 211, 153, 0.45)"
                      : "0 4px 16px rgba(0, 0, 0, 0.45)",
                }}
              >
                {formatStackmatTime(frameState.timerMs)}
              </span>
              <span
                style={{
                  marginTop: `${Math.round(8 * scale)}px`,
                  fontSize: `${Math.round(16 * scale)}px`,
                  fontWeight: 700,
                  letterSpacing: "0.26em",
                  textTransform: "uppercase",
                  color: "#64748b",
                }}
              >
                {frameState.phaseKind === "DONE"
                  ? "SOLVED"
                  : frameState.timerRunning
                    ? "RUNNING"
                    : "STACKMAT"}
              </span>
            </div>

            {/* Right Stackmat Sensor Dot */}
            <div
              style={{
                width: `${Math.round(20 * scale)}px`,
                height: `${Math.round(20 * scale)}px`,
                borderRadius: "50%",
                backgroundColor: timerDotColor,
                boxShadow: `0 0 ${Math.round(16 * scale)}px ${timerDotColor}`,
              }}
            />
          </div>
        )}
      </div>

      {/* Custom timed Vietnamese/UTF-8 text labels */}
      {overlays.labels &&
        overlays.labels.map((label, idx) => {
          const opacity = computeLabelOpacity(label, frameState.timeMs);
          if (opacity <= 0.005) return null;

          const posStyle = getLabelPositionStyle(
            label.pos ?? "bottom",
            scale,
            isPortrait
          );
          const fontSize = Math.round((label.fontSize ?? 44) * scale);
          const bg = label.backgroundColor ?? "rgba(15, 23, 42, 0.78)";
          const isTransparentBg = bg === "transparent" || bg === "none";

          return (
            <div
              key={`${idx}-${label.atMs ?? 0}-${label.text.slice(0, 16)}`}
              style={{
                position: "absolute",
                maxWidth: `${Math.round(width * 0.86)}px`,
                padding: isTransparentBg
                  ? "0px"
                  : `${Math.round(16 * scale)}px ${Math.round(28 * scale)}px`,
                borderRadius: isTransparentBg
                  ? "0px"
                  : `${Math.round(20 * scale)}px`,
                background: isTransparentBg ? "transparent" : bg,
                border: isTransparentBg
                  ? "none"
                  : `${Math.max(1, Math.round(1.5 * scale))}px solid rgba(255, 255, 255, 0.16)`,
                boxShadow: isTransparentBg
                  ? "none"
                  : "0 12px 32px rgba(0, 0, 0, 0.45)",
                color: label.color ?? "#ffffff",
                fontSize: `${fontSize}px`,
                fontWeight: 700,
                lineHeight: 1.32,
                whiteSpace: "pre-wrap",
                textShadow: "0 3px 12px rgba(0, 0, 0, 0.65)",
                opacity,
                ...posStyle,
              }}
            >
              {label.text}
            </div>
          );
        })}
    </div>
  );
};
