import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { recordRenderHistory } from "@/lib/db";
import {
  buildTimelinePlan,
  resolveRenderConfig,
  type RenderJobConfig,
} from "@/lib/rubik";
import { buildOutputDownloadUrl } from "./downloadUrl";
import { ensureRenderServer } from "./serverManager";

export interface RenderImageInput extends Partial<RenderJobConfig> {
  /** Exact timestamp in ms to capture (default 0). */
  timeMs?: number;
  /** If true, captures the end state after all moves complete. */
  atEnd?: boolean;
  /** Image format: "png" (supports alpha) or "jpeg". Default "png". */
  imageFormat?: "png" | "jpeg";
  /** JPEG quality (1-100, default 92). */
  quality?: number;
}

export interface RenderImageResult {
  outputPath: string;
  downloadUrl: string;
  timeMs: number;
  width: number;
  height: number;
  format: "png" | "jpeg";
  transparentBackground: boolean;
  embedOverlays: boolean;
}

export interface RenderImageOptions {
  baseUrl?: string;
  publicBaseUrl?: string;
  outputsDir?: string;
  source?: "web" | "mcp";
}

function sanitizeImageName(name?: string): string {
  if (!name || !name.trim()) {
    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .replace("T", "_")
      .slice(0, 19);
    return `rubik_snap_${stamp}`;
  }
  const cleaned = name
    .trim()
    .replace(/\.(png|jpe?g)$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || `rubik_snap_${Date.now()}`;
}

function runPlaywrightImageWorker(payload: {
  baseUrl: string;
  config: RenderJobConfig;
  timeMs: number;
  atEnd: boolean;
  imageFormat: "png" | "jpeg";
  quality: number;
  outputPath: string;
}): Promise<{ timeMs: number; durationMs: number }> {
  const workerPath = path.resolve(
    process.cwd(),
    "src",
    "lib",
    "render",
    "playwrightImageWorker.mjs"
  );

  return new Promise((resolve, reject) => {
    const proc = spawn("node", [workerPath], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    proc.on("error", (err) => {
      reject(
        new Error(
          `Failed to launch Node.js Playwright image worker: ${err.message}`
        )
      );
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `Playwright image worker failed (exit ${code}): ${stderr.trim() || "Unknown error"}`
          )
        );
        return;
      }
      try {
        const lines = stdout.trim().split(/\r?\n/);
        const lastLine = lines[lines.length - 1] || "{}";
        const parsed = JSON.parse(lastLine) as {
          timeMs: number;
          durationMs: number;
        };
        resolve({
          timeMs: parsed.timeMs,
          durationMs: parsed.durationMs,
        });
      } catch (err) {
        reject(
          new Error(
            `Failed to parse image worker output: ${err instanceof Error ? err.message : String(err)}`
          )
        );
      }
    });

    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

export async function renderRubikImage(
  rawInput: RenderImageInput,
  options: RenderImageOptions = {}
): Promise<RenderImageResult> {
  const config = resolveRenderConfig(rawInput);

  // Validate syntax & build timeline up front
  buildTimelinePlan(config);

  const imageFormat: "png" | "jpeg" =
    rawInput.imageFormat === "jpeg" && !config.transparentBackground
      ? "jpeg"
      : "png";
  const quality = Math.max(1, Math.min(100, rawInput.quality ?? 92));
  const ext = imageFormat === "jpeg" ? "jpg" : "png";

  const outputsDir = path.resolve(
    options.outputsDir ?? path.join(process.cwd(), "outputs")
  );
  fs.mkdirSync(outputsDir, { recursive: true });

  const baseName = sanitizeImageName(config.outputName);
  const outputPath = path.resolve(outputsDir, `${baseName}.${ext}`);

  const renderConfig: RenderJobConfig = config.embedOverlays
    ? config
    : {
        ...config,
        showPhaseBadge: false,
        showMoveTape: false,
        showTimer: false,
      };

  const server = await ensureRenderServer(options.baseUrl);

  try {
    const { timeMs } = await runPlaywrightImageWorker({
      baseUrl: server.baseUrl,
      config: renderConfig,
      timeMs: rawInput.timeMs ?? 0,
      atEnd: Boolean(rawInput.atEnd),
      imageFormat,
      quality,
      outputPath,
    });

    recordRenderHistory({
      kind: "image",
      outputPath,
      width: config.width,
      height: config.height,
      durationMs: Math.round(timeMs),
      format: imageFormat,
      source: options.source ?? "mcp",
      config,
    });

    const downloadUrl = buildOutputDownloadUrl(
      outputPath,
      options.publicBaseUrl ?? options.baseUrl
    );

    return {
      outputPath,
      downloadUrl,
      timeMs,
      width: config.width,
      height: config.height,
      format: imageFormat,
      transparentBackground: imageFormat === "png" && config.transparentBackground,
      embedOverlays: config.embedOverlays,
    };
  } finally {
    await server.cleanup();
  }
}
