"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { RubikStage } from "@/components/cube";
import {
  buildTimelinePlan,
  evaluateTimeline,
  resolveRenderConfig,
  type RenderJobConfig,
  type TimelinePlan,
} from "@/lib/rubik";

interface RubikRenderHandle {
  isReady: () => boolean;
  init: (
    rawConfig: Partial<RenderJobConfig>
  ) => Promise<{
    totalDurationMs: number;
    totalSolveMoves: number;
    width: number;
    height: number;
  }>;
  seekTo: (timeMs: number) => Promise<void>;
  getInfo: () => {
    totalDurationMs: number;
    width: number;
    height: number;
  };
}

declare global {
  interface Window {
    __RUBIK_RENDER__?: RubikRenderHandle;
  }
}

function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function readConfigFromQuery(): Partial<RenderJobConfig> {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const encoded = params.get("config");
  if (!encoded) {
    const moves = params.get("moves") ?? "R U R' U'";
    return { moves };
  }
  try {
    return JSON.parse(encoded) as Partial<RenderJobConfig>;
  } catch {
    try {
      const json = atob(encoded);
      return JSON.parse(json) as Partial<RenderJobConfig>;
    } catch {
      return { moves: "R U R' U'" };
    }
  }
}

export default function RenderRoutePage() {
  const [config, setConfig] = useState<RenderJobConfig>(() =>
    resolveRenderConfig(readConfigFromQuery())
  );
  const [timeMs, setTimeMs] = useState<number>(0);
  const canvasReadyRef = useRef<boolean>(false);

  const plan: TimelinePlan = useMemo(() => buildTimelinePlan(config), [config]);
  const planRef = useRef<TimelinePlan>(plan);
  planRef.current = plan;

  const configRef = useRef<RenderJobConfig>(config);
  configRef.current = config;

  const frameState = useMemo(
    () => evaluateTimeline(plan, timeMs),
    [plan, timeMs]
  );

  // Ensure html/body background is completely transparent when transparentBackground is enabled
  useEffect(() => {
    const customBg = config.backgroundColor ?? config.cubeStyle?.backgroundColor;
    const bg = config.transparentBackground
      ? "transparent"
      : (customBg ?? "#040710");
    document.documentElement.style.background = bg;
    document.body.style.background = bg;
    document.body.style.overflow = "hidden";
    document.body.style.margin = "0";
    document.body.style.padding = "0";
  }, [
    config.transparentBackground,
    config.backgroundColor,
    config.cubeStyle?.backgroundColor,
  ]);

  const handleCanvasReady = useCallback(() => {
    canvasReadyRef.current = true;
  }, []);

  // Expose deterministic render controller on window.__RUBIK_RENDER__
  useEffect(() => {
    window.__RUBIK_RENDER__ = {
      isReady: () => canvasReadyRef.current,
      init: async (rawConfig: Partial<RenderJobConfig>) => {
        const resolved = resolveRenderConfig(rawConfig);
        const nextPlan = buildTimelinePlan(resolved);
        flushSync(() => {
          setConfig(resolved);
          setTimeMs(0);
        });
        await waitForPaint();
        return {
          totalDurationMs: nextPlan.totalDurationMs,
          totalSolveMoves: nextPlan.totalSolveMoves,
          width: resolved.width,
          height: resolved.height,
        };
      },
      seekTo: async (nextTimeMs: number) => {
        flushSync(() => {
          setTimeMs(nextTimeMs);
        });
        await waitForPaint();
      },
      getInfo: () => ({
        totalDurationMs: planRef.current.totalDurationMs,
        width: configRef.current.width,
        height: configRef.current.height,
      }),
    };

    return () => {
      delete window.__RUBIK_RENDER__;
    };
  }, []);

  return (
    <main
      style={{
        width: `${config.width}px`,
        height: `${config.height}px`,
        overflow: "hidden",
        margin: 0,
        padding: 0,
        background: config.transparentBackground
          ? "transparent"
          : (config.backgroundColor ??
            config.cubeStyle?.backgroundColor ??
            "#040710"),
      }}
    >
      <RubikStage
        frameState={frameState}
        width={config.width}
        height={config.height}
        zoom={config.zoom}
        cameraAngle={config.cameraAngle}
        dimOpacity={config.dimOpacity}
        highlightLayer={config.highlightLayer}
        turnArrow={config.turnArrow}
        cubeStyle={config.cubeStyle}
        backgroundColor={config.backgroundColor}
        idleMotion={config.idleMotion}
        showcaseOnDone={config.showcaseOnDone}
        turnShake={config.turnShake}
        overlays={{
          showPhaseBadge: config.showPhaseBadge,
          showMoveTape: config.showMoveTape,
          showTimer: config.showTimer,
          transparentBackground: config.transparentBackground,
          labels: config.labels,
        }}
        onCanvasReady={handleCanvasReady}
      />
    </main>
  );
}
