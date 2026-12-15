# `rubik-mcp` — Agent Integration Guide (Streamable HTTP MCP)

`rubik-mcp` is a deterministic 3D 3x3 Rubik's Cube animation, snapshot, and timeline **Streamable HTTP MCP server** (`POST /api/mcp`). Downstream AI agents (e.g. video editors, Shorts/Reels pipelines, Remotion/FFmpeg agents) can connect directly over HTTPS to validate WCA algorithms, generate frame-accurate move timelines (`.moves.json`), render `.mp4`/transparent `.webm` videos with synthesized speedcube sound effects, and export high-resolution `.png`/`.jpg` cutouts.

## Connection (Streamable HTTP)

- **Endpoint:** `https://<your-domain>/api/mcp`
- **Auth:** `Authorization: Bearer <mcp_api_key>` (or `x-mcp-token` header, or `?token=<mcp_api_key>`)
- **MCP Client Config (`mcp_config.json`):**
  ```json
  {
    "mcpServers": {
      "rubik-mcp": {
        "serverUrl": "https://<your-domain>/api/mcp",
        "headers": {
          "Authorization": "Bearer <mcp_api_key>"
        }
      }
    }
  }
  ```

---

## 1. Cube Orientation & WCA Notation

- **Default solved orientation (CFOP White-Cross on Bottom):**
  - `U` (Up): **Yellow (`Y`)**
  - `D` (Down): **White (`W`)**
  - `F` (Front): **Blue (`B`)**
  - `B` (Back): **Green (`G`)**
  - `R` (Right): **Red (`R`)**
  - `L` (Left): **Orange (`O`)**
- **Supported WCA notation:**
  - Face moves: `U`, `D`, `L`, `R`, `F`, `B`
  - Wide moves: `u`, `d`, `l`, `r`, `f`, `b` (or `Uw`, `Dw`, `Lw`, `Rw`, `Fw`, `Bw`)
  - Slice moves: `M`, `E`, `S`
  - Cube rotations: `x`, `y`, `z`
  - Modifiers: `""` (90° CW), `"'"` (90° CCW), `"2"` (180°), `"2'"` (180° CCW)
- **Tip for WCA scrambles:** Standard WCA scrambles assume White on Top / Green in Front. Prepend `x2` to `setupMoves` if adapting a raw WCA scramble to Yellow-on-Top / White-Cross-on-Bottom.

---

## 2. Available MCP Tools

### 1) `list_rubik_presets`
Returns built-in render presets and FFmpeg availability.
- **Built-in preset IDs:**
  - `shorts_speedsolve` — `1080×1920`, 60fps, `.mp4`, fast turns (`145ms`), Stackmat timer + phase/move overlays.
  - `shorts_tutorial` — `1080×1920`, 60fps, `.mp4`, slower turns (`360ms`), `quart-in-out` easing.
  - `landscape_overlay` — `1920×1080`, 60fps, transparent `.webm`, no timer (`showTimer: false`).

### 2) `preview_rubik_state`
Validates WCA syntax, counts moves, estimates duration, and returns the exact 6-face 3×3 color grids + `isSolved`.
- **Input:**
  - `setupMoves?` (`string`): Scramble/setup applied before `moves`.
  - `moves` (`string`, required): Move sequence to validate and simulate.
- **Use this first** before rendering to verify syntax and confirm the cube ends in the expected state (e.g. solved or White Cross complete on `faces.D`).

### 3) `export_rubik_timeline_json`
Generates frame-accurate phase & move timestamps (`startMs`, `endMs`, `startFrame`, `endFrame`) **without rendering video**. Fast (<50ms).
- **Input:** Same timing/phase/camera parameters as `render_rubik_animation`, plus optional `outputName` (if provided, saves `<outputName>.moves.json` to `./outputs/` and returns `movesJsonPath` + `movesJsonDownloadUrl`).

### 4) `render_rubik_animation`
Deterministically renders a 3D Rubik's Cube video (`.mp4` or transparent `.webm`) and optionally writes a sidecar `.moves.json`.
- **Required:** Provide at least one of `moves`, `phases`, or `idleDurationMs` (`> 0` for a standalone idle clip).
- **Key Input Parameters:**
  - `setupMoves?` (`string`): Scramble/setup applied before solving (or before idle clip).
  - `animateScramble?` (`boolean`, default `false`): Animate `setupMoves` as a fast `SCRAMBLE` phase.
  - `moves?` (`string`): Single-phase solve moves.
  - `phases?` (`Array<{ label: string; moves: string; cameraAngle?: CameraAngle }>`): Multi-phase solve with per-phase camera angles.
  - `idleDurationMs?` (`number`, `200–60000`): Render a standalone gentle-sway `IDLE` video (when `moves`/`phases` are omitted).
  - `idleLabel?` (`string`, default `"IDLE"`): Badge label for idle clip.
  - `preset?` (`"shorts_speedsolve" | "shorts_tutorial" | "landscape_overlay"`)
  - `width?` (`number`, default `1080`), `height?` (`number`, default `1920`), `fps?` (`number`, default `60`)
  - `format?` (`"mp4" | "webm"`, default `"mp4"`; automatically `"webm"` if `transparentBackground: true`)
  - `transparentBackground?` (`boolean`, default `false`)
  - `zoom?` (`number`, `0.4–2.5`, default `1.0`)
  - `spotlight?`: CFOP piece masking (all 6 centers stay lit): `"none"` (full color) | `"auto"` (auto-infer from phase label: Cross/F2L/OLL/PLL) | `"cross"` (centers + 4 white cross edges) | `"f2l"` (centers + first 2 layers) | `"f2l-fr"` (cross + FR pair) | `"oll"` (F2L + yellow top stickers only) | `"pll"` (full color). Also supported per phase via `phases[].spotlight`.
  - `cameraAngle?`: `"front-top-right"` (default) | `"front-top-left"` | `"front-bottom-right"` | `"top-down"` | `"bottom-up"` | `"back"` | `"front"`
  - `cameraCuts?` (`Array<{ startMs: number; cameraAngle: CameraAngle; transitionMs?: number }>`): Change camera angle at any timestamp (`transitionMs: 0` for hard cut, default `320` for smooth spherical glide).
  - `cameraTransitionMs?` (`number`, default `320`)
  - `turnDurationMs?`, `pauseBetweenMovesMs?`, `pauseBetweenPhasesMs?`, `inspectionMs?`, `doneHoldMs?`
  - `easing?`: `"cubic-out"` | `"quart-in-out"` | `"linear"`
  - `idleMotion?` (`boolean`, default `true`): Gentle left-right sway during idle/inspection.
  - `showcaseOnDone?` (`boolean`, default `true`): Smooth 360° multi-face spin during `DONE`.
  - `turnShake?` (`boolean`, default `true`): Subtle mechanical recoil/shake on each turn.
  - `enableSound?` (`boolean`, default `true`): Synthesized speedcube click/clack audio per move (AAC in `.mp4`, Opus in `.webm`).
  - `embedOverlays?` (`boolean`, default `true`): Set `false` for a **clean 3D-only video** (no text/timer) so an external editor can render its own HUD.
  - `exportMovesJson?` (`boolean`, default `false`): Set `true` to also write `<outputName>.moves.json` next to the video.
  - `showPhaseBadge?`, `showMoveTape?`, `showTimer?` (`boolean`)
  - `outputName?` (`string`): Output filename without extension.
- **Output:**
  ```json
  {
    "outputPath": "/app/outputs/clip_01.webm",
    "downloadUrl": "https://your-domain/api/outputs/clip_01.webm?token=...",
    "movesJsonPath": "/app/outputs/clip_01.moves.json",
    "movesJsonDownloadUrl": "https://your-domain/api/outputs/clip_01.moves.json?token=...",
    "durationMs": 5420,
    "solveDurationMs": 2320,
    "width": 1080,
    "height": 1920,
    "fps": 60,
    "frameCount": 326,
    "format": "webm",
    "transparentBackground": true,
    "embedOverlays": false,
    "totalSolveMoves": 14
  }
  ```

### 5) `render_rubik_image`
Exports a high-res PNG (supports alpha transparency) or JPEG snapshot at any timestamp or final state.
- **Key Input Parameters:** `setupMoves?`, `moves?`, `phases?`, `timeMs?` (default `0`), `atEnd?` (`boolean`), `imageFormat?` (`"png" | "jpeg"`), `quality?` (`1–100`), `width?`, `height?`, `zoom?`, `cameraAngle?`, `cameraCuts?`, `transparentBackground?`, `embedOverlays?`, `outputName?`.
- **Output:** `{ outputPath, downloadUrl, timeMs, width, height, format, transparentBackground, embedOverlays }`.

---

## 3. Recommended Workflows for Video-Editing Agents

### A. Clean Transparent Clip + Move Timeline JSON (Best for External Editors)
Use this when your editing agent (Remotion / FFmpeg / CapCut) builds its own text, captions, and background:
```json
{
  "preset": "shorts_speedsolve",
  "setupMoves": "F R U' R' U R U R2 F' R U R U' R'",
  "phases": [
    { "label": "PLL (T-PERM)", "moves": "R U R' U' R' F R2 U' R' U' R U R' F'", "cameraAngle": "front-top-right" }
  ],
  "transparentBackground": true,
  "format": "webm",
  "embedOverlays": false,
  "exportMovesJson": true,
  "enableSound": true,
  "turnShake": true,
  "outputName": "tperm_clean"
}
```
Then fetch `downloadUrl` (the transparent `.webm`) and `movesJsonDownloadUrl` (exact `startMs/endMs` and `startFrame/endFrame` for every move).

### B. Standalone Idle B-Roll Clip with Camera Glide
```json
{
  "idleDurationMs": 4000,
  "idleLabel": "READY",
  "cameraAngle": "front-top-right",
  "cameraCuts": [
    { "startMs": 1800, "cameraAngle": "front-bottom-right", "transitionMs": 450 }
  ],
  "transparentBackground": true,
  "embedOverlays": false,
  "idleMotion": true,
  "fps": 60,
  "outputName": "idle_broll"
}
```

### C. Transparent PNG Cutout / Thumbnail
```json
{
  "setupMoves": "R U R' U'",
  "atEnd": true,
  "cameraAngle": "front-bottom-right",
  "zoom": 1.15,
  "transparentBackground": true,
  "embedOverlays": false,
  "imageFormat": "png",
  "width": 1080,
  "height": 1080,
  "outputName": "thumb_cutout"
}
```

---

## 4. Downloading Files & Retention Policy

- Every render response includes `downloadUrl` (and `movesJsonDownloadUrl` when applicable) already authenticated via `?token=<mcp_api_key>`. You can download directly with `curl -L "<downloadUrl>&download=1" -o file.mp4` or HTTP `GET`.
- **Auto-cleanup:** The server automatically clears `./outputs/` every day at **00:00 (`Asia/Ho_Chi_Minh`)**. Download and store any assets you need immediately after rendering.
