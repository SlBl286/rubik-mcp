import { spawn, spawnSync } from "node:child_process";

export interface FfmpegCheckResult {
  available: boolean;
  version?: string;
  installHint?: string;
}

const INSTALL_HINT =
  "FFmpeg was not found on your PATH. Install it and restart your terminal:\n" +
  "• Windows: winget install Gyan.FFmpeg (or choco install ffmpeg)\n" +
  "• macOS:   brew install ffmpeg\n" +
  "• Linux:   sudo apt install ffmpeg";

export function checkFfmpeg(): FfmpegCheckResult {
  try {
    const res = spawnSync("ffmpeg", ["-version"], {
      encoding: "utf8",
      timeout: 5000,
    });
    if (res.status === 0 && res.stdout) {
      const firstLine = res.stdout.split(/\r?\n/)[0]?.trim();
      return { available: true, version: firstLine };
    }
  } catch {
    // fall through
  }
  return {
    available: false,
    installHint: INSTALL_HINT,
  };
}

export interface FfmpegPipeOptions {
  fps: number;
  width: number;
  height: number;
  format: "mp4" | "webm";
  transparentBackground: boolean;
  outputPath: string;
  draft?: boolean;
  crf?: number;
  bitrate?: string;
  keyframeIntervalMs?: number;
}

export interface FfmpegPipeEncoder {
  writeFrame: (pngBuffer: Buffer) => Promise<void>;
  finish: () => Promise<void>;
  abort: () => void;
}

export function createFfmpegPipeEncoder(
  options: FfmpegPipeOptions
): FfmpegPipeEncoder {
  const args: string[] = [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "-framerate",
    String(options.fps),
    "-i",
    "-",
  ];

  const gopFrames =
    typeof options.keyframeIntervalMs === "number" &&
    options.keyframeIntervalMs > 0
      ? Math.max(1, Math.round((options.keyframeIntervalMs / 1000) * options.fps))
      : undefined;

  if (options.format === "webm") {
    const crf =
      typeof options.crf === "number"
        ? Math.max(0, Math.min(63, Math.round(options.crf)))
        : options.draft
          ? 34
          : 24;
    args.push(
      "-c:v",
      "libvpx-vp9",
      "-pix_fmt",
      options.transparentBackground ? "yuva420p" : "yuv420p",
      "-b:v",
      options.bitrate?.trim() || "0",
      "-crf",
      String(crf),
      "-deadline",
      "realtime",
      "-cpu-used",
      options.draft ? "8" : "4",
      "-row-mt",
      "1",
      "-auto-alt-ref",
      "0"
    );
    if (gopFrames) {
      args.push("-g", String(gopFrames));
    }
    args.push(options.outputPath);
  } else {
    const crf =
      typeof options.crf === "number"
        ? Math.max(0, Math.min(51, Math.round(options.crf)))
        : options.draft
          ? 28
          : 18;
    args.push(
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      options.draft ? "ultrafast" : "veryfast"
    );
    if (options.bitrate?.trim()) {
      args.push("-b:v", options.bitrate.trim());
    } else {
      args.push("-crf", String(crf));
    }
    if (gopFrames) {
      args.push("-g", String(gopFrames), "-keyint_min", String(gopFrames));
    }
    args.push("-movflags", "+faststart", options.outputPath);
  }

  const proc = spawn("ffmpeg", args, {
    stdio: ["pipe", "ignore", "pipe"],
  });

  let stderr = "";
  let aborted = false;
  proc.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });

  const exitPromise = new Promise<void>((resolve, reject) => {
    proc.on("error", (err) => {
      if (aborted) resolve();
      else reject(err);
    });
    proc.on("close", (code) => {
      if (aborted || code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `FFmpeg exited with code ${code}.${stderr ? ` Details: ${stderr.trim()}` : ""}`
          )
        );
      }
    });
  });

  return {
    writeFrame: (pngBuffer: Buffer) =>
      new Promise<void>((resolve, reject) => {
        if (!proc.stdin.writable) {
          reject(new Error("FFmpeg stdin is not writable."));
          return;
        }
        const ok = proc.stdin.write(pngBuffer, (err) => {
          if (err) reject(err);
        });
        if (ok) {
          resolve();
        } else {
          proc.stdin.once("drain", () => resolve());
        }
      }),
    finish: async () => {
      if (proc.stdin.writable) {
        proc.stdin.end();
      }
      await exitPromise;
    },
    abort: () => {
      aborted = true;
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    },
  };
}
