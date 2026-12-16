"use client";

import React, { useMemo } from "react";
import { Download } from "lucide-react";
import {
  renderCubeDiagramSvg,
  type CubeState,
  type DiagramKind,
  type FaceColor,
  type ResolvedSpotlight,
} from "@/lib/rubik";

export interface CubeDiagramPreviewProps {
  cubeState: CubeState;
  kind: DiagramKind;
  spotlight?: ResolvedSpotlight;
  dimOpacity?: number;
  colors?: Partial<Record<FaceColor, string>>;
  bodyColor?: string;
  backgroundColor?: string;
  transparentBackground?: boolean;
  showFaceLabels?: boolean;
  title?: string;
  subtitle?: string;
  fileNameBase?: string;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportSvgStringAsPng(
  svg: string,
  width: number,
  height: number,
  filename: string,
  scale = 2
): Promise<void> {
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to rasterize SVG"));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );
    if (!pngBlob) throw new Error("Failed to encode PNG");
    downloadBlob(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const CubeDiagramPreview: React.FC<CubeDiagramPreviewProps> = ({
  cubeState,
  kind,
  spotlight = "none",
  dimOpacity,
  colors,
  bodyColor,
  backgroundColor,
  transparentBackground = false,
  showFaceLabels = true,
  title,
  subtitle,
  fileNameBase,
}) => {
  const { svg, width, height } = useMemo(
    () =>
      renderCubeDiagramSvg(cubeState, {
        kind,
        spotlight,
        dimOpacity,
        colors,
        bodyColor,
        backgroundColor,
        transparentBackground,
        showFaceLabels,
        title,
        subtitle,
      }),
    [
      cubeState,
      kind,
      spotlight,
      dimOpacity,
      colors,
      bodyColor,
      backgroundColor,
      transparentBackground,
      showFaceLabels,
      title,
      subtitle,
    ]
  );

  const safeBase =
    (fileNameBase || (kind === "net" ? "rubik-net" : "rubik-case"))
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_") || "rubik-diagram";

  const handleDownloadSvg = () => {
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    downloadBlob(blob, `${safeBase}.svg`);
  };

  const handleDownloadPng = async () => {
    await exportSvgStringAsPng(svg, width, height, `${safeBase}.png`, 2);
  };

  return (
    <div className="w-full flex flex-col items-center gap-3">
      <div
        className={`w-full rounded-2xl border border-slate-700/80 p-3 flex items-center justify-center overflow-hidden ${
          transparentBackground ? "checkerboard-bg" : "bg-slate-950/90"
        }`}
        style={{ minHeight: "340px" }}
      >
        <div
          className="w-full flex items-center justify-center [&>svg]:max-w-full [&>svg]:max-h-[460px] [&>svg]:h-auto [&>svg]:w-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>

      <div className="w-full flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-400 font-mono">
          {kind === "net" ? "Trải phẳng 6 mặt" : "Sơ đồ Top-Down (OLL/PLL)"} •{" "}
          {width * 2}×{height * 2}px PNG
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Tải SVG
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Tải PNG (2x HD)
          </button>
        </div>
      </div>
    </div>
  );
};
