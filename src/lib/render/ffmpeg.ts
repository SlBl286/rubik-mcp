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

  if (options.format === "webm") {
    args.push(
      "-c:v",
      "libvpx-vp9",
      "-pix_fmt",
      options.transparentBackground ? "yuva420p" : "yuv420p",
      "-b:v",
      "0",
      "-crf",
      "24",
      "-deadline",
      "realtime",
      "-cpu-used",
      "4",
      "-auto-alt-ref",
      "0",
      options.outputPath
    );
  } else {
    args.push(
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-movflags",
      "+faststart",
      options.outputPath
    );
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
