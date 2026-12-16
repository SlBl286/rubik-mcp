import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordRenderHistory } from "@/lib/db";
import {
  buildMovesTimelineJson,
  buildTimelinePlan,
  resolveRenderConfig,
  type RenderJobConfig,
} from "@/lib/rubik";
import { writeTimelineAudioWav } from "./audioTrack";
import { buildOutputDownloadUrl } from "./downloadUrl";
import { checkFfmpeg } from "./ffmpeg";
import { ensureRenderServer } from "./serverManager";

export interface RenderVideoResult {
  outputPath: string;
  downloadUrl: string;
  movesJsonPath?: string;
  movesJsonDownloadUrl?: string;
  durationMs: number;
  solveDurationMs: number;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  format: "mp4" | "webm";
  draft: boolean;
  transparentBackground: boolean;
  embedOverlays: boolean;
  totalSolveMoves: number;
}

export interface RenderVideoOptions {
  baseUrl?: string;
  publicBaseUrl?: string;
  outputsDir?: string;
  source?: "web" | "mcp";
  onProgress?: (currentFrame: number, totalFrames: number) => void;
}

function sanitizeOutputName(name?: string): string {
  if (!name || !name.trim()) {
    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .replace("T", "_")
      .slice(0, 19);
    return `rubik_${stamp}`;
  }
  const cleaned = name
    .trim()
    .replace(/\.(mp4|webm)$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || `rubik_${Date.now()}`;
}

function runPlaywrightWorker(
  payload: {
    baseUrl: string;
    config: RenderJobConfig;
    outputPath: string;
    audioPath?: string;
  },
  onProgress?: (currentFrame: number, totalFrames: number) => void
): Promise<{ durationMs: number; frameCount: number }> {
  const workerPath = path.resolve(
    process.cwd(),
    "src",
    "lib",
    "render",
    "playwrightWorker.mjs"
  );

  return new Promise((resolve, reject) => {
    const proc = spawn("node", [workerPath], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdoutBuf = "";
    let lastDoneLine = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      const parts = stdoutBuf.split(/\r?\n/);
      stdoutBuf = parts.pop() ?? "";
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed) as {
            type?: string;
            ok?: boolean;
            frame?: number;
            totalFrames?: number;
          };
          if (
            msg.type === "progress" &&
            typeof msg.frame === "number" &&
            typeof msg.totalFrames === "number"
          ) {
            onProgress?.(msg.frame, msg.totalFrames);
          } else if (msg.type === "done" || msg.ok) {
            lastDoneLine = trimmed;
          }
        } catch {
          // ignore non-JSON line
        }
      }
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    proc.on("error", (err) => {
      reject(
        new Error(
          `Failed to launch Node.js Playwright worker: ${err.message}`
        )
      );
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `Playwright render worker failed (exit ${code}): ${stderr.trim() || "Unknown error"}`
          )
        );
        return;
      }
      try {
        const finalLine = lastDoneLine || stdoutBuf.trim() || "{}";
        const parsed = JSON.parse(finalLine) as {
          ok?: boolean;
          durationMs: number;
          frameCount: number;
        };
        resolve({
          durationMs: parsed.durationMs,
          frameCount: parsed.frameCount,
        });
      } catch (err) {
        reject(
          new Error(
            `Failed to parse worker output: ${err instanceof Error ? err.message : String(err)}`
          )
        );
      }
    });

    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

export async function renderRubikAnimation(
  rawInput: Partial<RenderJobConfig>,
  options: RenderVideoOptions = {}
): Promise<RenderVideoResult> {
  const hasMoves = Boolean(rawInput.moves && rawInput.moves.trim().length > 0);
  const hasPhases = Boolean(rawInput.phases && rawInput.phases.length > 0);
  const hasIdleClip = Boolean(
    rawInput.idleDurationMs && rawInput.idleDurationMs > 0
  );
  if (!hasMoves && !hasPhases && !hasIdleClip) {
    throw new Error(
      'You must provide "moves", "phases", or "idleDurationMs" (> 0 for a standalone idle clip).'
    );
  }

  const config = resolveRenderConfig(rawInput);

  // Validate syntax & build timeline up front before launching browser/ffmpeg
  const plan = buildTimelinePlan(config);

  const ffmpeg = checkFfmpeg();
  if (!ffmpeg.available) {
    throw new Error(ffmpeg.installHint ?? "FFmpeg is not installed.");
  }

  const outputsDir = path.resolve(
    options.outputsDir ?? path.join(process.cwd(), "outputs")
  );
  fs.mkdirSync(outputsDir, { recursive: true });

  const baseName = sanitizeOutputName(config.outputName);
  const outputPath = path.resolve(outputsDir, `${baseName}.${config.format}`);

  const renderConfig: RenderJobConfig = config.embedOverlays
    ? config
    : {
        ...config,
        showPhaseBadge: false,
        showMoveTape: false,
        showTimer: false,
      };

  let tempAudioPath: string | undefined;
  if (config.enableSound) {
    const candidateWav = path.join(
      os.tmpdir(),
      `rubik_audio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.wav`
    );
    if (writeTimelineAudioWav(plan, candidateWav)) {
      tempAudioPath = candidateWav;
    }
  }

  const server = await ensureRenderServer(options.baseUrl);

  try {
    const { durationMs, frameCount } = await runPlaywrightWorker(
      {
        baseUrl: server.baseUrl,
        config: renderConfig,
        outputPath,
        audioPath: tempAudioPath,
      },
      options.onProgress
    );

    let movesJsonPath: string | undefined;
    if (config.exportMovesJson) {
      movesJsonPath = path.resolve(outputsDir, `${baseName}.moves.json`);
      const payload = buildMovesTimelineJson(plan, config, {
        outputPath,
        frameCount,
      });
      fs.writeFileSync(movesJsonPath, JSON.stringify(payload, null, 2), "utf8");
    }

    recordRenderHistory({
      kind: "video",
      outputPath,
      movesJsonPath,
      width: config.width,
      height: config.height,
      durationMs,
      format: config.format,
      source: options.source ?? "mcp",
      config,
    });

    const downloadUrl = buildOutputDownloadUrl(
      outputPath,
      options.publicBaseUrl ?? options.baseUrl
    );
    const movesJsonDownloadUrl = movesJsonPath
      ? buildOutputDownloadUrl(
          movesJsonPath,
          options.publicBaseUrl ?? options.baseUrl
        )
      : undefined;

    return {
      outputPath,
      downloadUrl,
      movesJsonPath,
      movesJsonDownloadUrl,
      durationMs,
      solveDurationMs: Math.max(0, plan.solveEndMs - plan.solveStartMs),
      width: config.width,
      height: config.height,
      fps: config.fps,
      frameCount,
      format: config.format,
      draft: Boolean(config.draft),
      transparentBackground: config.transparentBackground,
      embedOverlays: config.embedOverlays,
      totalSolveMoves: plan.totalSolveMoves,
    };
  } finally {
    await server.cleanup();
    if (tempAudioPath) {
      try {
        fs.unlinkSync(tempAudioPath);
      } catch {
        // ignore cleanup error
      }
    }
  }
}
