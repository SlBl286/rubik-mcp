import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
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

const cameraAngleSchema = z.enum([
  "front-top-right",
  "front-top-left",
  "front-bottom-right",
  "top-down",
  "bottom-up",
  "back",
  "front",
]);

const spotlightSchema = z.enum([
  "none",
  "auto",
  "cross",
  "f2l",
  "f2l-fr",
  "oll",
  "pll",
]);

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
          .describe(
            "Optional setup/scramble moves applied before solving or idle clip."
          ),
        phases: z
          .array(
            z.object({
              label: z
                .string()
                .describe("Phase badge label (e.g. XXCROSS, F2L, OLL, PLL)."),
              moves: z.string().describe("WCA notation moves for this phase."),
              cameraAngle: cameraAngleSchema
                .optional()
                .describe("Optional camera angle override for this phase."),
              spotlight: spotlightSchema
                .optional()
                .describe(
                  'Optional CFOP spotlight mask for this phase ("none", "auto", "cross", "f2l", "f2l-fr", "oll", "pll").'
                ),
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
          .describe(
            'Optional phase badge label for standalone idle clip (default "IDLE").'
          ),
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
        spotlight: spotlightSchema
          .optional()
          .describe(
            'CFOP sticker spotlight mask (6 centers always lit): "none", "auto", "cross", "f2l", "f2l-fr", "oll", "pll".'
          ),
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
        turnShake: z.boolean().optional(),
        enableSound: z.boolean().optional(),
        format: z.enum(["mp4", "webm"]).optional(),
        transparentBackground: z.boolean().optional(),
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
        const result = await renderRubikAnimation(args, {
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

  // 4. export_rubik_timeline_json
  server.registerTool(
    "export_rubik_timeline_json",
    {
      description:
        "Generate (and optionally save to ./outputs/) the frame-accurate moves & phases timeline JSON without rendering video — ideal for downstream video editing agents.",
      inputSchema: {
        moves: z.string().optional(),
        setupMoves: z.string().optional(),
        phases: z
          .array(
            z.object({
              label: z.string(),
              moves: z.string(),
              cameraAngle: cameraAngleSchema.optional(),
              spotlight: spotlightSchema.optional(),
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
        spotlight: spotlightSchema
          .optional()
          .describe(
            'CFOP sticker spotlight mask (6 centers always lit): "none", "auto", "cross", "f2l", "f2l-fr", "oll", "pll".'
          ),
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

  // 5. render_rubik_image
  server.registerTool(
    "render_rubik_image",
    {
      description:
        "Render a high-resolution PNG (supports transparent background) or JPEG image snapshot of the 3x3 Rubik's Cube at any timestamp or final state, saved in ./outputs/.",
      inputSchema: {
        setupMoves: z.string().optional(),
        moves: z.string().optional(),
        phases: z
          .array(
            z.object({
              label: z.string(),
              moves: z.string(),
              cameraAngle: cameraAngleSchema.optional(),
              spotlight: spotlightSchema.optional(),
            })
          )
          .optional(),
        preset: z.string().optional(),
        timeMs: z.number().min(0).optional(),
        atEnd: z.boolean().optional(),
        imageFormat: z.enum(["png", "jpeg"]).optional().default("png"),
        quality: z.number().int().min(1).max(100).optional(),
        width: z.number().int().min(320).max(3840).optional(),
        height: z.number().int().min(320).max(3840).optional(),
        zoom: z.number().min(0.4).max(2.5).optional(),
        cameraAngle: cameraAngleSchema.optional(),
        spotlight: spotlightSchema
          .optional()
          .describe(
            'CFOP sticker spotlight mask (6 centers always lit): "none", "auto", "cross", "f2l", "f2l-fr", "oll", "pll".'
          ),
        cameraCuts: z
          .array(
            z.object({
              startMs: z.number().min(0),
              cameraAngle: cameraAngleSchema,
              transitionMs: z.number().min(0).max(3000).optional(),
            })
          )
          .optional(),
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

  return server;
}
