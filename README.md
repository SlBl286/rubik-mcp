# Rubik MCP — 3x3 Animation Studio & Video Exporter

Next.js (App Router) + TypeScript + Three.js + Bun studio and **MCP Server** for generating deterministic 3x3 Rubik's Cube animation videos (`1080×1920` 9:16 Shorts/Reels by default, or `1920×1080` 16:9, with optional transparent `.webm` background).

## Prerequisites

- **Bun** (`>= 1.1`)
- **FFmpeg** available on `PATH`
  - Windows: `winget install Gyan.FFmpeg`
  - macOS: `brew install ffmpeg`
  - Linux: `sudo apt install ffmpeg`
- **Playwright Chromium** (installed once after `bun install`):

```bash
bun install
bunx playwright install chromium
```

## Quick Start

### 1. Run Web Studio Preview

```bash
bun run dev
```

Open `http://localhost:3000` to preview moves/phases live, toggle overlays (`Phase Badge`, `Move Tape`, `Stackmat Timer`, `Transparent Background`), scrub the timeline, and export `.mp4` / `.webm` videos directly to `./outputs/`.

### 2. Run Unit Tests

```bash
bun test
```

### 3. Run MCP Server (stdio)

```bash
bun run mcp
```

> Tip: Running `bun run build` once lets the MCP server auto-launch `next start` faster when rendering videos without a running dev server.

## Configure MCP Server in Antigravity (`mcp_config.json`)

Add the following entry to your Antigravity MCP configuration (update `cwd` / path if you cloned elsewhere):

```json
{
  "mcpServers": {
    "rubik-mcp": {
      "command": "bun",
      "args": ["run", "e:/Code/rubik-mcp/src/mcp/server.ts"],
      "cwd": "e:/Code/rubik-mcp"
    }
  }
}
```

### Exposed MCP Tools

1. `preview_rubik_state` — Validate WCA notation, count moves, estimate duration, and inspect the resulting 6-face cube state.
2. `list_rubik_presets` — List built-in presets (`shorts_speedsolve`, `shorts_tutorial`, `landscape_overlay`).
3. `render_rubik_animation` — Deterministically render each frame via Playwright (`/render` + `window.__RUBIK_RENDER__.seekTo(timeMs)`) and pipe PNG frames into FFmpeg to `./outputs/`.

## Example JSON Payload for `render_rubik_animation`

```json
{
  "preset": "shorts_speedsolve",
  "setupMoves": "F R U' R' U R U R2 F' R U R U' R' R U2 R' U' R U' R' F' U' F U R U' R'",
  "animateScramble": false,
  "inspectionMs": 700,
  "turnDurationMs": 150,
  "fps": 60,
  "width": 1080,
  "height": 1920,
  "format": "mp4",
  "transparentBackground": false,
  "showTimer": true,
  "outputName": "cfop_shorts_demo",
  "phases": [
    { "label": "F2L LAST PAIR", "moves": "R U R' U' F' U F" },
    { "label": "OLL (SUNE)", "moves": "R U R' U R U2 R'" },
    { "label": "PLL (T-PERM)", "moves": "R U R' U' R' F R2 U' R' U' R U R' F'" }
  ]
}
```
