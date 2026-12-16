"use client";

import React from "react";
import type {
  CameraAngle,
  CubeStyleConfig,
  RenderOverlayOptions,
  TimelineFrameState,
} from "@/lib/rubik";
import { RubikCanvas } from "./RubikCanvas";
import { RubikOverlay } from "./RubikOverlay";

export interface RubikStageProps {
  frameState: TimelineFrameState;
  width: number;
  height: number;
  zoom?: number;
  cameraAngle?: CameraAngle;
  dimOpacity?: number;
  highlightLayer?: boolean;
  turnArrow?: boolean;
  cubeStyle?: CubeStyleConfig;
  backgroundColor?: string;
  idleMotion?: boolean;
  showcaseOnDone?: boolean;
  turnShake?: boolean;
  overlays: RenderOverlayOptions;
  onCanvasReady?: () => void;
}

export const RubikStage: React.FC<RubikStageProps> = ({
  frameState,
  width,
  height,
  zoom = 1,
  cameraAngle = "front-top-right",
  dimOpacity,
  highlightLayer = false,
  turnArrow = false,
  cubeStyle,
  backgroundColor,
  idleMotion = true,
  showcaseOnDone = true,
  turnShake = true,
  overlays,
  onCanvasReady,
}) => {
  const customBg = backgroundColor ?? cubeStyle?.backgroundColor;
  const stageBackground = overlays.transparentBackground
    ? "transparent"
    : customBg
      ? customBg
      : "radial-gradient(circle at 50% 44%, #172038 0%, #0a0f1d 55%, #040710 100%)";

  return (
    <div
      style={{
        position: "relative",
        width: `${width}px`,
        height: `${height}px`,
        overflow: "hidden",
        background: stageBackground,
      }}
    >
      {!overlays.transparentBackground && !customBg && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(circle at 50% 48%, rgba(99, 102, 241, 0.16) 0%, rgba(15, 23, 42, 0) 52%)",
            pointerEvents: "none",
          }}
        />
      )}

      <RubikCanvas
        frameState={frameState}
        width={width}
        height={height}
        zoom={zoom}
        cameraAngle={cameraAngle}
        dimOpacity={dimOpacity}
        highlightLayer={highlightLayer}
        turnArrow={turnArrow}
        cubeStyle={cubeStyle}
        idleMotion={idleMotion}
        showcaseOnDone={showcaseOnDone}
        turnShake={turnShake}
        transparentBackground={overlays.transparentBackground}
        onReady={onCanvasReady}
      />

      <RubikOverlay
        frameState={frameState}
        width={width}
        height={height}
        overlays={overlays}
      />
    </div>
  );
};
