import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  RUBIK_CASE_PRESETS,
  RUBIK_PRESETS,
  applyMoves,
  buildMovesTimelineJson,
  buildTimelinePlan,
  createSolvedCubeState,
  getCubeFaces,
  isCubeSolved,
  renderCubeDiagramSvg,
  resolveRenderConfig,
  resolveSpotlightForPhase,
  tryParseMoves,
} from "../lib/rubik";
import {
  buildOutputDownloadUrl,
  checkFfmpeg,
  getRenderJobStatus,
  listRenderJobs,
  renderRubikAnimation,
  renderRubikImage,
  submitRenderJob,
} from "../lib/render";

const cameraAngleSchema = z.enum([
  "front-top-right",
  "front-top-left",
  "front-bottom-right",
  "top-down",
  "bottom-up",
  "back",
  "front",
]);

const customCameraSchema = z
  .object({
    azimuthDeg: z
      .number()
      .min(-360)
      .max(360)
      .optional()
      .describe(
        "Horizontal orbit angle in degrees (0 = front +Z, 45 = front-right, -45 = front-left, 180 = back)."
      ),
    elevationDeg: z
      .number()
      .min(-89)
      .max(89)
      .optional()
      .describe(
        "Vertical elevation angle in degrees (0 = level, +30 = looking down, -30 = looking up)."
      ),
    distance: z
      .number()
      .positive()
      .max(40)
      .optional()
      .describe(
        "Camera distance override: <= 3.5 multiplies auto-framed distance (1 = default); > 3.5 sets explicit 3D units."
      ),
    rollDeg: z
      .number()
      .min(-180)
      .max(180)
      .optional()
      .describe("Camera roll in degrees around view axis (default 0)."),
    fov: z
      .number()
      .min(15)
      .max(85)
      .optional()
      .describe("Vertical field of view in degrees (default 36)."),
    lookAtY: z
      .number()
      .min(-5)
      .max(5)
      .optional()
      .describe("Vertical lookAt target offset."),
  })
  .describe("Continuous spherical camera parameters.");

const spotlightPresetSchema = z.enum([
  "none",
  "auto",
  "cross",
  "f2l",
  "f2l-fr",
  "oll",
  "pll",
]);

const customSpotlightSchema = z
  .object({
    stickers: z
      .array(z.string())
      .optional()
      .describe(
        'Pieces or single stickers to keep lit. Examples: ["D","D,F","D,R"] (center + edges), ["D,F,R","F,R"] (F2L pair), ["U:U,F"] (only U sticker of UF edge), ["layer:D"].'
      ),
    pieces: z
      .array(z.string())
      .optional()
      .describe('Alias for stickers (e.g. ["D,F", "D,F,R"]).'),
    base: z
      .enum(["none", "cross", "f2l", "f2l-fr", "oll"])
      .optional()
      .describe("Optional CFOP base preset to extend with extra stickers/pieces."),
    includeCenters: z
      .boolean()
      .optional()
      .describe(
        "Always keep all 6 center caps lit (default true if base is set, false when only stickers/pieces are listed)."
      ),
    dim: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe(
        "Dimmed sticker brightness/color retention (0 = dark gray, 0.35 = readable tinted dim, 1 = full color)."
      ),
    dimOpacity: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("Alias for dim (0..1)."),
  })
  .describe(
    'Custom per-piece/per-sticker spotlight mask, e.g. { "stickers": ["D","D,F","D,R"], "dim": 0.35 }.'
  );

const spotlightSchema = z.union([spotlightPresetSchema, customSpotlightSchema]);

const pauseBeforeSchema = z
  .union([
    z.array(z.number().min(0).max(10000)),
    z.record(z.string(), z.number().min(0).max(10000)),
  ])
  .describe(
    'Extra pause in ms BEFORE specific moves: array by 0-based move index (e.g. [0, 600, 0]) or map of index/notation -> ms (e.g. {"1": 600, "U": 500}).'
  );

const holdBeforeSchema = z
  .record(z.string(), z.number().min(0).max(10000))
  .describe(
    'Map of move notation (e.g. {"U": 600, "R\'": 400}) or 0-based index -> ms to hold before executing that move.'
  );

const cubeStyleSchema = z
  .object({
    colors: z
      .object({
        W: z.string().optional(),
        Y: z.string().optional(),
        G: z.string().optional(),
        B: z.string().optional(),
        R: z.string().optional(),
        O: z.string().optional(),
      })
      .optional()
      .describe("Brand hex color overrides per face color (W/Y/G/B/R/O)."),
    bodyColor: z
      .string()
      .optional()
      .describe('Cubie plastic body hex color (default "#0f1117").'),
    stickerSize: z
      .number()
      .min(0.65)
      .max(0.96)
      .optional()
      .describe("Sticker size 0.65..0.96 (smaller = thicker border, default 0.895)."),
    stickerRadius: z
      .number()
      .min(0.01)
      .max(0.35)
      .optional()
      .describe("Sticker corner radius 0.01..0.35 (default 0.085)."),
    stickerRoughness: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("Sticker roughness 0..1 (lower = glossier, default 0.24)."),
    stickerMetalness: z.number().min(0).max(1).optional(),
    stickerClearcoat: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("Clearcoat gloss 0..1 (default 0)."),
    bodyRoughness: z.number().min(0).max(1).optional(),
    lighting: z
      .object({
        preset: z.enum(["studio", "soft", "dramatic", "bright"]).optional(),
        ambientIntensity: z.number().min(0).max(5).optional(),
        keyIntensity: z.number().min(0).max(5).optional(),
        fillIntensity: z.number().min(0).max(5).optional(),
        rimIntensity: z.number().min(0).max(5).optional(),
        exposure: z.number().min(0.2).max(3).optional(),
      })
      .optional(),
    dropShadow: z
      .boolean()
      .optional()
      .describe("Enable soft 3D drop shadow beneath the cube."),
    shadowOpacity: z.number().min(0).max(1).optional(),
    backgroundColor: z
      .string()
      .optional()
      .describe(
        'Solid CSS background color (e.g. "#0b1120", "#ffffff") or CSS gradient when transparentBackground is false.'
      ),
  })
  .describe("Custom 3D cube appearance, palette, lighting, shadow, and background.");

const overlayLabelSchema = z.object({
  text: z
    .string()
    .describe("Overlay text (supports full Vietnamese UTF-8 diacritics)."),
  atMs: z.number().min(0).optional().describe("Start time in ms (default 0)."),
  durationMs: z
    .number()
    .min(0)
    .optional()
    .describe("Visible duration in ms (if omitted, stays visible until end)."),
  pos: z
    .enum([
      "top",
      "top-left",
      "top-right",
      "center",
      "bottom",
      "bottom-left",
      "bottom-right",
    ])
    .optional()
    .describe('Position preset (default "bottom").'),
  fontSize: z
    .number()
    .min(12)
    .max(160)
    .optional()
    .describe("Font size in px at 1080p scale (default 44)."),
  color: z.string().optional().describe('Text color (default "#ffffff").'),
  backgroundColor: z
    .string()
    .optional()
    .describe('Pill background color (default "rgba(15, 23, 42, 0.78)"). Use "transparent" for bare text.'),
  fadeMs: z
    .number()
    .min(0)
    .max(2000)
    .optional()
    .describe("Fade in/out duration in ms (default 150)."),
});

const phaseSchema = z.object({
  label: z
    .string()
    .describe("Phase badge label (e.g. XXCROSS, F2L, OLL, PLL)."),
  moves: z.string().describe("WCA notation moves for this phase."),
  cameraAngle: cameraAngleSchema
    .optional()
    .describe("Optional camera angle preset override for this phase."),
  camera: customCameraSchema
    .optional()
    .describe("Optional continuous camera override for this phase."),
  spotlight: spotlightSchema
    .optional()
    .describe("Optional spotlight preset or custom piece/sticker object for this phase."),
  pauseBefore: pauseBeforeSchema.optional(),
  holdBefore: holdBeforeSchema.optional(),
});

const cameraCutSchema = z.object({
  startMs: z.number().min(0),
  cameraAngle: cameraAngleSchema.optional(),
  camera: customCameraSchema.optional(),
  transitionMs: z.number().min(0).max(3000).optional(),
});

export interface RubikMcpServerOptions {
  /** Internal Next.js URL used by Playwright (e.g. http://127.0.0.1:3000). */
  baseUrl?: string;
  /** Public URL used to construct downloadUrl links (e.g. https://rubik.domain.com). */
  publicBaseUrl?: string;
}

export function createRubikMcpServer(
  options: RubikMcpServerOptions = {}
): McpServer {
  const server = new McpServer({
    name: "rubik-mcp",
    version: "0.2.0",
  });

  // 1. preview_rubik_state
  server.registerTool(
    "preview_rubik_state",
    {
      description:
        "Validate WCA Rubik's Cube notation, count moves, estimate video duration, and return the resulting 6-face state after applying setupMoves and moves.",
      inputSchema: {
        setupMoves: z
          .string()
          .optional()
          .describe("Optional WCA scramble/setup moves applied before moves."),
        moves: z
          .string()
          .describe("WCA notation move sequence to validate and simulate."),
      },
    },
    async ({ setupMoves, moves }) => {
      if (setupMoves) {
        const setupParsed = tryParseMoves(setupMoves);
        if (!setupParsed.ok) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    valid: false,
                    field: "setupMoves",
                    error: setupParsed.error,
                    token: setupParsed.token,
                    tokenIndex: setupParsed.tokenIndex,
                    startOffset: setupParsed.startOffset,
                    endOffset: setupParsed.endOffset,
                  },
                  null,
                  2
                ),
              },
            ],
            isError: true,
          };
        }
      }

      const movesParsed = tryParseMoves(moves);
      if (!movesParsed.ok) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  valid: false,
                  field: "moves",
                  error: movesParsed.error,
                  token: movesParsed.token,
                  tokenIndex: movesParsed.tokenIndex,
                  startOffset: movesParsed.startOffset,
                  endOffset: movesParsed.endOffset,
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }

      const setupList = setupMoves ? tryParseMoves(setupMoves) : null;
      const setupMoveArray = setupList && setupList.ok ? setupList.moves : [];

      let state = createSolvedCubeState();
      state = applyMoves(state, setupMoveArray);
      state = applyMoves(state, movesParsed.moves);

      const faces = getCubeFaces(state);
      const solved = isCubeSolved(state);

      const defaultCfg = resolveRenderConfig({ setupMoves, moves });
      const plan = buildTimelinePlan(defaultCfg);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                valid: true,
                setupMoveCount: setupMoveArray.length,
                moveCount: movesParsed.moves.length,
                totalMoves: setupMoveArray.length + movesParsed.moves.length,
                estimatedDurationMs: plan.totalDurationMs,
                estimatedSolveDurationMs: Math.max(
                  0,
                  plan.solveEndMs - plan.solveStartMs
                ),
                isSolved: solved,
                faces,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 2. list_rubik_presets
  server.registerTool(
    "list_rubik_presets",
    {
      description:
        "List built-in Rubik's Cube video rendering presets (9:16 Shorts speedsolve, 9:16 tutorial, 16:9 transparent overlay).",
      inputSchema: {},
    },
    async () => {
      const ffmpeg = checkFfmpeg();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                presets: RUBIK_PRESETS,
                ffmpegAvailable: ffmpeg.available,
                ffmpegVersion: ffmpeg.version ?? null,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 3. render_rubik_animation
  server.registerTool(
    "render_rubik_animation",
    {
      description:
        "Render a deterministic 3D 3x3 Rubik's Cube animation video (.mp4 or transparent .webm) saved in ./outputs/ using Playwright and FFmpeg. Set async=true for long clips (>12s) to submit a background job and avoid Cloudflare 524 timeouts, then poll with get_render_job. Set draft=true for fast 480p/12fps preview renders.",
      inputSchema: {
        moves: z
          .string()
          .optional()
          .describe(
            "WCA notation moves string (required unless phases or idleDurationMs is provided)."
          ),
        setupMoves: z
          .string()
          .optional()
          .describe(
            "Optional setup/scramble moves applied before solving or idle clip."
          ),
        phases: z
          .array(phaseSchema)
          .optional()
          .describe("Optional multi-phase solve timeline."),
        idleDurationMs: z
          .number()
          .int()
          .min(200)
          .max(60000)
          .optional()
          .describe(
            "Render a standalone idle clip of this duration in ms (when moves & phases are omitted)."
          ),
        idleLabel: z
          .string()
          .optional()
          .describe(
            'Optional phase badge label for standalone idle clip (default "IDLE").'
          ),
        preset: z
          .string()
          .optional()
          .describe(
            "Preset ID: shorts_speedsolve, shorts_tutorial, or landscape_overlay."
          ),
        async: z
          .boolean()
          .optional()
          .default(false)
          .describe(
            "If true, enqueue the render job in the background and return { jobId, status } immediately (prevents Cloudflare 524 timeouts on long clips). Poll with get_render_job."
          ),
        draft: z
          .boolean()
          .optional()
          .default(false)
          .describe(
            "Fast preview mode: scales short side to 480p (preserving aspect ratio), caps fps at 12, and uses fast FFmpeg encoding."
          ),
        animateScramble: z
          .boolean()
          .optional()
          .describe("If true, animate setupMoves as a fast SCRAMBLE phase."),
        turnDurationMs: z.number().int().min(30).max(3000).optional(),
        pauseBetweenMovesMs: z.number().int().min(0).max(2000).optional(),
        pauseBetweenPhasesMs: z.number().int().min(0).max(3000).optional(),
        pauseBefore: pauseBeforeSchema.optional(),
        holdBefore: holdBeforeSchema.optional(),
        inspectionMs: z.number().int().min(0).max(10000).optional(),
        doneHoldMs: z.number().int().min(0).max(10000).optional(),
        easing: z.enum(["cubic-out", "quart-in-out", "linear"]).optional(),
        fps: z.number().int().min(10).max(120).optional(),
        width: z.number().int().min(320).max(3840).optional(),
        height: z.number().int().min(320).max(3840).optional(),
        zoom: z.number().min(0.4).max(2.5).optional(),
        cameraAngle: cameraAngleSchema.optional(),
        camera: customCameraSchema.optional(),
        spotlight: spotlightSchema
          .optional()
          .describe(
            'Spotlight preset ("none"|"auto"|"cross"|"f2l"|"f2l-fr"|"oll"|"pll") OR custom object { stickers: ["D","D,F","D,R"], dim: 0.35 }.'
          ),
        dimOpacity: z
          .number()
          .min(0)
          .max(1)
          .optional()
          .describe(
            "Dimmed sticker brightness/color retention (0 = dark gray, 0.35 = readable tinted dim, 1 = full color)."
          ),
        highlightLayer: z
          .boolean()
          .optional()
          .describe(
            "Highlight the rotating (or upcoming emphasized) layer with a subtle glow during moves."
          ),
        turnArrow: z
          .boolean()
          .optional()
          .describe(
            "Render a 3D curved turn direction arrow around the rotating layer (great for teaching notation)."
          ),
        cubeStyle: cubeStyleSchema.optional(),
        backgroundColor: z
          .string()
          .optional()
          .describe(
            'Solid CSS background color or gradient when transparentBackground is false (e.g. "#0b1120").'
          ),
        labels: z
          .array(overlayLabelSchema)
          .optional()
          .describe(
            "Timed text overlay labels with full Vietnamese UTF-8 support."
          ),
        cameraCuts: z.array(cameraCutSchema).optional(),
        cameraTransitionMs: z.number().int().min(0).max(3000).optional(),
        idleMotion: z.boolean().optional(),
        showcaseOnDone: z.boolean().optional(),
        turnShake: z.boolean().optional(),
        enableSound: z.boolean().optional(),
        format: z.enum(["mp4", "webm"]).optional(),
        transparentBackground: z.boolean().optional(),
        crf: z
          .number()
          .int()
          .min(0)
          .max(63)
          .optional()
          .describe(
            "FFmpeg CRF quality factor (higher = smaller file; default 18 for mp4, 24 for webm)."
          ),
        bitrate: z
          .string()
          .optional()
          .describe('Optional FFmpeg target video bitrate (e.g. "2M", "1500k").'),
        keyframeIntervalMs: z
          .number()
          .int()
          .min(100)
          .max(30000)
          .optional()
          .describe(
            "Keyframe (GOP) interval in ms (e.g. 500 or 1000) for smoother scrubbing/seeking in editors."
          ),
        showPhaseBadge: z.boolean().optional(),
        showMoveTape: z.boolean().optional(),
        showTimer: z.boolean().optional(),
        embedOverlays: z.boolean().optional(),
        exportMovesJson: z.boolean().optional(),
        outputName: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const { async: isAsync, ...renderArgs } = args;

        if (isAsync) {
          const submitted = submitRenderJob(renderArgs, {
            baseUrl: options.baseUrl,
            publicBaseUrl: options.publicBaseUrl,
            source: "mcp",
          });
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(submitted, null, 2),
              },
            ],
          };
        }

        const result = await renderRubikAnimation(renderArgs, {
          baseUrl: options.baseUrl,
          publicBaseUrl: options.publicBaseUrl,
          source: "mcp",
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { error: err instanceof Error ? err.message : String(err) },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 4. get_render_job
  server.registerTool(
    "get_render_job",
    {
      description:
        "Poll the status, live frame progress, and final output (downloadUrl, movesJsonDownloadUrl, etc.) of an async render job submitted via render_rubik_animation(async: true).",
      inputSchema: {
        jobId: z
          .string()
          .describe("Job ID returned by render_rubik_animation(async: true)."),
      },
    },
    async ({ jobId }) => {
      const job = getRenderJobStatus(jobId);
      if (!job) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { error: `Render job not found: ${jobId}` },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                jobId: job.id,
                status: job.status,
                progress: Number(job.progress.toFixed(3)),
                currentFrame: job.currentFrame,
                totalFrames: job.totalFrames,
                createdAt: job.createdAt,
                updatedAt: job.updatedAt,
                startedAt: job.startedAt,
                completedAt: job.completedAt,
                ...(job.result ? { result: job.result } : {}),
                ...(job.error ? { error: job.error } : {}),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 5. list_render_jobs
  server.registerTool(
    "list_render_jobs",
    {
      description:
        "List recent async Rubik's Cube render jobs and their statuses.",
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional().default(20),
        status: z
          .enum(["queued", "running", "completed", "failed"])
          .optional(),
      },
    },
    async ({ limit, status }) => {
      const jobs = listRenderJobs(limit, status).map((job) => ({
        jobId: job.id,
        status: job.status,
        progress: Number(job.progress.toFixed(3)),
        currentFrame: job.currentFrame,
        totalFrames: job.totalFrames,
        createdAt: job.createdAt,
        completedAt: job.completedAt,
        ...(job.result ? { result: job.result } : {}),
        ...(job.error ? { error: job.error } : {}),
      }));

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ jobs }, null, 2),
          },
        ],
      };
    }
  );

  // 6. export_rubik_timeline_json
  server.registerTool(
    "export_rubik_timeline_json",
    {
      description:
        "Generate (and optionally save to ./outputs/) the frame-accurate moves & phases timeline JSON (including parsed face/direction/turns per move) without rendering video — ideal for downstream video editing agents.",
      inputSchema: {
        moves: z.string().optional(),
        setupMoves: z.string().optional(),
        phases: z.array(phaseSchema).optional(),
        idleDurationMs: z.number().int().min(200).max(60000).optional(),
        idleLabel: z.string().optional(),
        preset: z.string().optional(),
        draft: z.boolean().optional(),
        animateScramble: z.boolean().optional(),
        turnDurationMs: z.number().int().min(30).max(3000).optional(),
        pauseBetweenMovesMs: z.number().int().min(0).max(2000).optional(),
        pauseBetweenPhasesMs: z.number().int().min(0).max(3000).optional(),
        pauseBefore: pauseBeforeSchema.optional(),
        holdBefore: holdBeforeSchema.optional(),
        inspectionMs: z.number().int().min(0).max(10000).optional(),
        doneHoldMs: z.number().int().min(0).max(10000).optional(),
        easing: z.enum(["cubic-out", "quart-in-out", "linear"]).optional(),
        fps: z.number().int().min(10).max(120).optional(),
        width: z.number().int().min(320).max(3840).optional(),
        height: z.number().int().min(320).max(3840).optional(),
        zoom: z.number().min(0.4).max(2.5).optional(),
        cameraAngle: cameraAngleSchema.optional(),
        camera: customCameraSchema.optional(),
        spotlight: spotlightSchema.optional(),
        dimOpacity: z.number().min(0).max(1).optional(),
        cameraCuts: z.array(cameraCutSchema).optional(),
        cameraTransitionMs: z.number().int().min(0).max(3000).optional(),
        idleMotion: z.boolean().optional(),
        showcaseOnDone: z.boolean().optional(),
        outputName: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const config = resolveRenderConfig({
          ...args,
          exportMovesJson: true,
        });
        const plan = buildTimelinePlan(config);
        const payload = buildMovesTimelineJson(plan, config);

        let savedPath: string | undefined;
        if (args.outputName && args.outputName.trim()) {
          const outputsDir = path.resolve(process.cwd(), "outputs");
          fs.mkdirSync(outputsDir, { recursive: true });
          const clean = args.outputName
            .trim()
            .replace(/\.json$/i, "")
            .replace(/\.moves$/i, "")
            .replace(/[^a-zA-Z0-9_-]+/g, "_");
          savedPath = path.resolve(
            outputsDir,
            `${clean || "rubik"}.moves.json`
          );
          fs.writeFileSync(savedPath, JSON.stringify(payload, null, 2), "utf8");
        }

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ...(savedPath
                    ? {
                        movesJsonPath: savedPath,
                        movesJsonDownloadUrl: buildOutputDownloadUrl(
                          savedPath,
                          options.publicBaseUrl
                        ),
                      }
                    : {}),
                  timeline: payload,
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { error: err instanceof Error ? err.message : String(err) },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 7. render_rubik_image
  server.registerTool(
    "render_rubik_image",
    {
      description:
        "Render a high-resolution PNG (supports transparent background) or JPEG image snapshot of the 3x3 Rubik's Cube at any timestamp or final state, saved in ./outputs/.",
      inputSchema: {
        setupMoves: z.string().optional(),
        moves: z.string().optional(),
        phases: z.array(phaseSchema).optional(),
        preset: z.string().optional(),
        draft: z.boolean().optional(),
        timeMs: z.number().min(0).optional(),
        atEnd: z.boolean().optional(),
        imageFormat: z.enum(["png", "jpeg"]).optional().default("png"),
        quality: z.number().int().min(1).max(100).optional(),
        width: z.number().int().min(320).max(3840).optional(),
        height: z.number().int().min(320).max(3840).optional(),
        zoom: z.number().min(0.4).max(2.5).optional(),
        cameraAngle: cameraAngleSchema.optional(),
        camera: customCameraSchema.optional(),
        spotlight: spotlightSchema.optional(),
        dimOpacity: z.number().min(0).max(1).optional(),
        highlightLayer: z.boolean().optional(),
        turnArrow: z.boolean().optional(),
        cubeStyle: cubeStyleSchema.optional(),
        backgroundColor: z.string().optional(),
        labels: z.array(overlayLabelSchema).optional(),
        cameraCuts: z.array(cameraCutSchema).optional(),
        transparentBackground: z.boolean().optional(),
        embedOverlays: z.boolean().optional(),
        showPhaseBadge: z.boolean().optional(),
        showMoveTape: z.boolean().optional(),
        showTimer: z.boolean().optional(),
        outputName: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await renderRubikImage(args, {
          baseUrl: options.baseUrl,
          publicBaseUrl: options.publicBaseUrl,
          source: "mcp",
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { error: err instanceof Error ? err.message : String(err) },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 8. render_rubik_diagram
  server.registerTool(
    "render_rubik_diagram",
    {
      description:
        'Render a crisp 2D Rubik\'s Cube diagram as SVG saved to ./outputs/: either an unfolded 6-face Cube Net ("net") or a classic Top-Down OLL/PLL/Last-Layer Case Diagram ("top-down"). Also supports loading built-in casePreset IDs.',
      inputSchema: {
        kind: z
          .enum(["net", "top-down"])
          .default("net")
          .describe(
            '"net" = unfolded 6-face cross net (U/L/F/R/B/D); "top-down" = 3x3 U-face + 4 side strips (ideal for OLL/PLL case cards).'
          ),
        casePreset: z
          .string()
          .optional()
          .describe(
            `Optional built-in case preset ID: ${RUBIK_CASE_PRESETS.map((c) => c.id).join(", ")}.`
          ),
        setupMoves: z
          .string()
          .optional()
          .describe("WCA setup moves applied to a solved cube."),
        moves: z
          .string()
          .optional()
          .describe("Optional additional moves applied after setupMoves."),
        spotlight: spotlightSchema.optional(),
        dimOpacity: z.number().min(0).max(1).optional(),
        title: z.string().optional().describe("Optional Vietnamese/UTF-8 title above the diagram."),
        subtitle: z.string().optional().describe("Optional algorithm subtitle below title."),
        showFaceLabels: z.boolean().optional().default(true),
        transparentBackground: z.boolean().optional().default(false),
        backgroundColor: z.string().optional(),
        outputName: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const presetCase = args.casePreset
          ? RUBIK_CASE_PRESETS.find((c) => c.id === args.casePreset)
          : undefined;
        if (args.casePreset && !presetCase) {
          throw new Error(
            `Unknown casePreset "${args.casePreset}". Available: ${RUBIK_CASE_PRESETS.map((c) => c.id).join(", ")}`
          );
        }

        const effectiveSetup = args.setupMoves ?? presetCase?.setupMoves ?? "";
        const effectiveMoves = args.moves ?? "";
        let state = createSolvedCubeState();
        if (effectiveSetup.trim()) {
          const parsed = tryParseMoves(effectiveSetup);
          if (!parsed.ok) throw new Error(`setupMoves: ${parsed.error}`);
          state = applyMoves(state, parsed.moves);
        }
        if (effectiveMoves.trim()) {
          const parsed = tryParseMoves(effectiveMoves);
          if (!parsed.ok) throw new Error(`moves: ${parsed.error}`);
          state = applyMoves(state, parsed.moves);
        }

        const resolvedSpot = resolveSpotlightForPhase(
          args.spotlight ?? presetCase?.spotlight ?? "none",
          presetCase?.category ?? "DIAGRAM",
          "SOLVE",
          args.dimOpacity
        );

        const { svg, width, height } = renderCubeDiagramSvg(state, {
          kind: args.kind,
          spotlight: resolvedSpot,
          dimOpacity: args.dimOpacity,
          title: args.title ?? presetCase?.name,
          subtitle: args.subtitle ?? presetCase?.solutionMoves,
          showFaceLabels: args.showFaceLabels,
          transparentBackground: args.transparentBackground,
          backgroundColor: args.backgroundColor,
        });

        const outputsDir = path.resolve(process.cwd(), "outputs");
        fs.mkdirSync(outputsDir, { recursive: true });
        const rawBase =
          args.outputName?.trim() ||
          presetCase?.id ||
          `rubik_${args.kind}_${Date.now()}`;
        const cleanBase =
          rawBase.replace(/\.svg$/i, "").replace(/[^a-zA-Z0-9_-]+/g, "_") ||
          `rubik_${args.kind}`;
        const outputPath = path.resolve(outputsDir, `${cleanBase}.svg`);
        fs.writeFileSync(outputPath, svg, "utf8");

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  outputPath,
                  downloadUrl: buildOutputDownloadUrl(
                    outputPath,
                    options.publicBaseUrl
                  ),
                  kind: args.kind,
                  width,
                  height,
                  format: "svg",
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { error: err instanceof Error ? err.message : String(err) },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    }
  );

  return server;
}
