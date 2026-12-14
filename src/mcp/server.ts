import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  RUBIK_PRESETS,
  applyMoves,
  buildMovesTimelineJson,
  buildTimelinePlan,
  createSolvedCubeState,
  getCubeFaces,
  isCubeSolved,
  resolveRenderConfig,
  tryParseMoves,
} from "../lib/rubik";
import {
  buildOutputDownloadUrl,
  checkFfmpeg,
  renderRubikAnimation,
  renderRubikImage,
} from "../lib/render";

const server = new McpServer({
  name: "rubik-mcp",
  version: "0.1.0",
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

const cameraAngleSchema = z.enum([
  "front-top-right",
  "front-top-left",
  "front-bottom-right",
  "top-down",
  "bottom-up",
  "back",
  "front",
]);

// 3. render_rubik_animation
server.registerTool(
  "render_rubik_animation",
  {
    description:
      "Render a deterministic 3D 3x3 Rubik's Cube animation video (.mp4 or transparent .webm) saved in ./outputs/ using Playwright and FFmpeg. Supports solve moves, multi-phase solves with per-phase camera angles, timestamp camera cuts, or standalone idle clips.",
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
        .describe("Optional setup/scramble moves applied before solving or idle clip."),
      phases: z
        .array(
          z.object({
            label: z.string().describe("Phase badge label (e.g. XXCROSS, F2L, OLL, PLL)."),
            moves: z.string().describe("WCA notation moves for this phase."),
            cameraAngle: cameraAngleSchema
              .optional()
              .describe("Optional camera angle override for this specific phase."),
          })
        )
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
        .describe('Optional phase badge label for standalone idle clip (default "IDLE").'),
      preset: z
        .string()
        .optional()
        .describe(
          "Preset ID: shorts_speedsolve, shorts_tutorial, or landscape_overlay."
        ),
      animateScramble: z
        .boolean()
        .optional()
        .describe("If true, animate setupMoves as a fast SCRAMBLE phase."),
      turnDurationMs: z
        .number()
        .int()
        .min(30)
        .max(3000)
        .optional()
        .describe("Duration of each 90-degree turn in milliseconds."),
      pauseBetweenMovesMs: z
        .number()
        .int()
        .min(0)
        .max(2000)
        .optional()
        .describe("Pause between consecutive moves in milliseconds."),
      pauseBetweenPhasesMs: z
        .number()
        .int()
        .min(0)
        .max(3000)
        .optional()
        .describe("Pause between solve phases in milliseconds."),
      inspectionMs: z
        .number()
        .int()
        .min(0)
        .max(10000)
        .optional()
        .describe("Inspection/ready hold duration before solve starts (ms)."),
      doneHoldMs: z
        .number()
        .int()
        .min(0)
        .max(10000)
        .optional()
        .describe("Hold duration on DONE screen after final move (ms)."),
      easing: z
        .enum(["cubic-out", "quart-in-out", "linear"])
        .optional()
        .describe("Turn animation easing curve."),
      fps: z
        .number()
        .int()
        .min(10)
        .max(120)
        .optional()
        .default(60)
        .describe("Output video framerate (default 60)."),
      width: z
        .number()
        .int()
        .min(320)
        .max(3840)
        .optional()
        .describe("Video width in pixels (default 1080 or preset value)."),
      height: z
        .number()
        .int()
        .min(320)
        .max(3840)
        .optional()
        .describe("Video height in pixels (default 1920 or preset value)."),
      zoom: z
        .number()
        .min(0.4)
        .max(2.5)
        .optional()
        .describe(
          "Camera zoom factor for the 3D cube (default 1.0; <1 zooms out, >1 zooms in)."
        ),
      cameraAngle: cameraAngleSchema
        .optional()
        .describe(
          'Default camera viewpoint preset: "front-top-right" (default), "front-top-left", "front-bottom-right", "top-down", "bottom-up", "back", or "front".'
        ),
      cameraCuts: z
        .array(
          z.object({
            startMs: z
              .number()
              .min(0)
              .describe("Timestamp in ms when this camera angle starts."),
            cameraAngle: cameraAngleSchema.describe("Target camera angle."),
            transitionMs: z
              .number()
              .min(0)
              .max(3000)
              .optional()
              .describe("Smooth glide duration in ms (0 = hard cut, default 320)."),
          })
        )
        .optional()
        .describe("Optional per-timestamp camera angle cuts/keyframes."),
      cameraTransitionMs: z
        .number()
        .int()
        .min(0)
        .max(3000)
        .optional()
        .describe("Default smooth camera transition duration in ms (default 320)."),
      idleMotion: z
        .boolean()
        .optional()
        .describe(
          "Gentle left-right idle sway during inspection/idle phases (default true)."
        ),
      showcaseOnDone: z
        .boolean()
        .optional()
        .describe(
          "Smooth 360-degree multi-face spin showcase after solve completes (default true)."
        ),
      turnShake: z
        .boolean()
        .optional()
        .describe(
          "Subtle tactile recoil/vibration on the cube during each turn (default true)."
        ),
      enableSound: z
        .boolean()
        .optional()
        .describe(
          "Synthesize and mux crisp speedcube click/clack audio on every move into the exported video (default true)."
        ),
      format: z
        .enum(["mp4", "webm"])
        .optional()
        .describe('Output container format: "mp4" or "webm".'),
      transparentBackground: z
        .boolean()
        .optional()
        .describe("Render with transparent background (forces .webm VP9 alpha)."),
      showPhaseBadge: z
        .boolean()
        .optional()
        .describe("Show top phase badge and step counter."),
      showMoveTape: z
        .boolean()
        .optional()
        .describe("Show highlighted move notation tape."),
      showTimer: z
        .boolean()
        .optional()
        .describe("Show Stackmat timer at the bottom."),
      embedOverlays: z
        .boolean()
        .optional()
        .describe(
          "Embed phase badge/move tape/timer into the video frames (default true; set false for clean 3D-only video for external editing agents)."
        ),
      exportMovesJson: z
        .boolean()
        .optional()
        .describe(
          "Also write a sidecar <outputName>.moves.json file with frame-accurate move timestamps & phases next to the video (default false)."
        ),
      outputName: z
        .string()
        .optional()
        .describe("Optional output filename (without extension)."),
    },
  },
  async (args) => {
    try {
      const result = await renderRubikAnimation({
        moves: args.moves,
        setupMoves: args.setupMoves,
        phases: args.phases,
        idleDurationMs: args.idleDurationMs,
        idleLabel: args.idleLabel,
        preset: args.preset,
        animateScramble: args.animateScramble,
        turnDurationMs: args.turnDurationMs,
        pauseBetweenMovesMs: args.pauseBetweenMovesMs,
        pauseBetweenPhasesMs: args.pauseBetweenPhasesMs,
        inspectionMs: args.inspectionMs,
        doneHoldMs: args.doneHoldMs,
        easing: args.easing,
        fps: args.fps,
        width: args.width,
        height: args.height,
        zoom: args.zoom,
        cameraAngle: args.cameraAngle,
        cameraCuts: args.cameraCuts,
        cameraTransitionMs: args.cameraTransitionMs,
        idleMotion: args.idleMotion,
        showcaseOnDone: args.showcaseOnDone,
        turnShake: args.turnShake,
        enableSound: args.enableSound,
        format: args.format,
        transparentBackground: args.transparentBackground,
        showPhaseBadge: args.showPhaseBadge,
        showMoveTape: args.showMoveTape,
        showTimer: args.showTimer,
        embedOverlays: args.embedOverlays,
        exportMovesJson: args.exportMovesJson,
        outputName: args.outputName,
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
              {
                error: err instanceof Error ? err.message : String(err),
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
);

// 4. export_rubik_timeline_json
server.registerTool(
  "export_rubik_timeline_json",
  {
    description:
      "Generate (and optionally save to ./outputs/) the frame-accurate moves & phases timeline JSON without rendering video — ideal for downstream video editing agents.",
    inputSchema: {
      moves: z.string().optional().describe("WCA notation moves string."),
      setupMoves: z.string().optional().describe("Optional setup/scramble moves."),
      phases: z
        .array(
          z.object({
            label: z.string(),
            moves: z.string(),
            cameraAngle: cameraAngleSchema.optional(),
          })
        )
        .optional(),
      idleDurationMs: z.number().int().min(200).max(60000).optional(),
      idleLabel: z.string().optional(),
      preset: z.string().optional(),
      animateScramble: z.boolean().optional(),
      turnDurationMs: z.number().int().min(30).max(3000).optional(),
      pauseBetweenMovesMs: z.number().int().min(0).max(2000).optional(),
      pauseBetweenPhasesMs: z.number().int().min(0).max(3000).optional(),
      inspectionMs: z.number().int().min(0).max(10000).optional(),
      doneHoldMs: z.number().int().min(0).max(10000).optional(),
      easing: z.enum(["cubic-out", "quart-in-out", "linear"]).optional(),
      fps: z.number().int().min(10).max(120).optional().default(60),
      width: z.number().int().min(320).max(3840).optional(),
      height: z.number().int().min(320).max(3840).optional(),
      zoom: z.number().min(0.4).max(2.5).optional(),
      cameraAngle: cameraAngleSchema.optional(),
      cameraCuts: z
        .array(
          z.object({
            startMs: z.number().min(0),
            cameraAngle: cameraAngleSchema,
            transitionMs: z.number().min(0).max(3000).optional(),
          })
        )
        .optional(),
      cameraTransitionMs: z.number().int().min(0).max(3000).optional(),
      idleMotion: z.boolean().optional(),
      showcaseOnDone: z.boolean().optional(),
      outputName: z
        .string()
        .optional()
        .describe(
          "If provided, saves <outputName>.moves.json to ./outputs/ and returns its path along with the JSON payload."
        ),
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
        savedPath = path.resolve(outputsDir, `${clean || "rubik"}.moves.json`);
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
                      movesJsonDownloadUrl: buildOutputDownloadUrl(savedPath),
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

// 5. render_rubik_image
server.registerTool(
  "render_rubik_image",
  {
    description:
      "Render a high-resolution PNG (supports transparent background) or JPEG image snapshot of the 3x3 Rubik's Cube at any timestamp or final state, saved in ./outputs/.",
    inputSchema: {
      setupMoves: z
        .string()
        .optional()
        .describe("Optional WCA setup/scramble moves applied before snapshot."),
      moves: z
        .string()
        .optional()
        .describe("Optional WCA moves string (use atEnd=true or timeMs to capture mid/post-moves)."),
      phases: z
        .array(
          z.object({
            label: z.string(),
            moves: z.string(),
            cameraAngle: cameraAngleSchema.optional(),
          })
        )
        .optional(),
      preset: z.string().optional(),
      timeMs: z
        .number()
        .min(0)
        .optional()
        .describe("Exact timestamp in ms to capture (default 0)."),
      atEnd: z
        .boolean()
        .optional()
        .describe("If true, captures the final cube state after all moves complete."),
      imageFormat: z
        .enum(["png", "jpeg"])
        .optional()
        .default("png")
        .describe('Output image format: "png" (supports transparency) or "jpeg".'),
      quality: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("JPEG quality 1-100 (default 92)."),
      width: z.number().int().min(320).max(3840).optional(),
      height: z.number().int().min(320).max(3840).optional(),
      zoom: z.number().min(0.4).max(2.5).optional(),
      cameraAngle: cameraAngleSchema.optional(),
      cameraCuts: z
        .array(
          z.object({
            startMs: z.number().min(0),
            cameraAngle: cameraAngleSchema,
            transitionMs: z.number().min(0).max(3000).optional(),
          })
        )
        .optional(),
      transparentBackground: z
        .boolean()
        .optional()
        .describe("Render transparent PNG cutout (default false)."),
      embedOverlays: z
        .boolean()
        .optional()
        .describe("Include text/timer overlays (default true; set false for clean 3D cube cutout)."),
      showPhaseBadge: z.boolean().optional(),
      showMoveTape: z.boolean().optional(),
      showTimer: z.boolean().optional(),
      outputName: z
        .string()
        .optional()
        .describe("Optional output filename (without extension)."),
    },
  },
  async (args) => {
    try {
      const result = await renderRubikImage({
        setupMoves: args.setupMoves,
        moves: args.moves,
        phases: args.phases,
        preset: args.preset,
        timeMs: args.timeMs,
        atEnd: args.atEnd,
        imageFormat: args.imageFormat,
        quality: args.quality,
        width: args.width,
        height: args.height,
        zoom: args.zoom,
        cameraAngle: args.cameraAngle,
        cameraCuts: args.cameraCuts,
        transparentBackground: args.transparentBackground,
        embedOverlays: args.embedOverlays,
        showPhaseBadge: args.showPhaseBadge,
        showMoveTape: args.showMoveTape,
        showTimer: args.showTimer,
        outputName: args.outputName,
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[rubik-mcp] MCP stdio server ready");
}

main().catch((err) => {
  console.error("[rubik-mcp] Fatal error:", err);
  process.exit(1);
});
