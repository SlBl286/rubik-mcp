import crypto from "node:crypto";
import {
  createRenderJobRecord,
  getRenderJobRecord,
  listRenderJobRecords,
  updateRenderJobRecord,
  type RenderJobRecord,
  type RenderJobStatus,
} from "@/lib/db";
import {
  buildTimelinePlan,
  resolveRenderConfig,
  type RenderJobConfig,
} from "@/lib/rubik";
import { checkFfmpeg } from "./ffmpeg";
import {
  renderRubikAnimation,
  type RenderVideoOptions,
  type RenderVideoResult,
} from "./videoRenderer";

export interface SubmittedRenderJob {
  jobId: string;
  status: RenderJobStatus;
  estimatedDurationMs: number;
  estimatedFrames: number;
  width: number;
  height: number;
  fps: number;
  format: "mp4" | "webm";
  draft: boolean;
  pollTool: "get_render_job";
}

interface QueuedTask {
  jobId: string;
  rawInput: Partial<RenderJobConfig>;
  options: RenderVideoOptions;
}

const GLOBAL_QUEUE_KEY = "__RUBIK_RENDER_JOB_QUEUE__";

interface JobQueueState {
  queue: QueuedTask[];
  running: boolean;
}

function getQueueState(): JobQueueState {
  const g = globalThis as unknown as Record<string, JobQueueState | undefined>;
  if (!g[GLOBAL_QUEUE_KEY]) {
    g[GLOBAL_QUEUE_KEY] = { queue: [], running: false };
  }
  return g[GLOBAL_QUEUE_KEY]!;
}

async function processQueue(): Promise<void> {
  const state = getQueueState();
  if (state.running) return;
  state.running = true;

  try {
    while (state.queue.length > 0) {
      const task = state.queue.shift()!;
      const startedAt = new Date().toISOString();
      updateRenderJobRecord(task.jobId, {
        status: "running",
        startedAt,
      });

      try {
        const result: RenderVideoResult = await renderRubikAnimation(
          task.rawInput,
          {
            ...task.options,
            onProgress: (currentFrame, totalFrames) => {
              const progress =
                totalFrames > 0
                  ? Math.min(0.99, currentFrame / totalFrames)
                  : 0;
              updateRenderJobRecord(task.jobId, {
                currentFrame,
                totalFrames,
                progress,
              });
            },
          }
        );

        updateRenderJobRecord(task.jobId, {
          status: "completed",
          progress: 1,
          currentFrame: result.frameCount,
          totalFrames: result.frameCount,
          result,
          completedAt: new Date().toISOString(),
        });
      } catch (err) {
        updateRenderJobRecord(task.jobId, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
          completedAt: new Date().toISOString(),
        });
      }
    }
  } finally {
    state.running = false;
  }
}

/**
 * Validate config/timeline up front, enqueue an asynchronous render job in SQLite,
 * and return immediately with a jobId (avoids Cloudflare 524 timeouts on long clips).
 */
export function submitRenderJob(
  rawInput: Partial<RenderJobConfig>,
  options: RenderVideoOptions = {}
): SubmittedRenderJob {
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
  const plan = buildTimelinePlan(config);

  const ffmpeg = checkFfmpeg();
  if (!ffmpeg.available) {
    throw new Error(ffmpeg.installHint ?? "FFmpeg is not installed.");
  }

  const estimatedFrames = Math.max(
    1,
    Math.ceil((plan.totalDurationMs / 1000) * config.fps)
  );
  const jobId = `job_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  createRenderJobRecord({
    id: jobId,
    totalFrames: estimatedFrames,
    source: options.source ?? "mcp",
    config,
  });

  const state = getQueueState();
  state.queue.push({ jobId, rawInput, options });

  // Kick off background processing on next tick so caller gets instant response
  setImmediate(() => {
    void processQueue();
  });

  return {
    jobId,
    status: state.running ? "queued" : "running",
    estimatedDurationMs: plan.totalDurationMs,
    estimatedFrames,
    width: config.width,
    height: config.height,
    fps: config.fps,
    format: config.format,
    draft: Boolean(config.draft),
    pollTool: "get_render_job",
  };
}

export function getRenderJobStatus(jobId: string): RenderJobRecord | null {
  return getRenderJobRecord(jobId);
}

export function listRenderJobs(
  limit = 20,
  status?: RenderJobStatus
): RenderJobRecord[] {
  return listRenderJobRecords(limit, status);
}
