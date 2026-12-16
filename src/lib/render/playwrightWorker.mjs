import { spawn } from "node:child_process";
import { chromium } from "playwright";

function createFfmpegEncoder({
  fps,
  format,
  transparentBackground,
  outputPath,
  audioPath,
  draft,
  crf,
  bitrate,
  keyframeIntervalMs,
}) {
  const args = [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "-framerate",
    String(fps),
    "-i",
    "-",
  ];

  if (audioPath) {
    args.push("-i", audioPath);
  }

  const gopFrames =
    typeof keyframeIntervalMs === "number" && keyframeIntervalMs > 0
      ? Math.max(1, Math.round((keyframeIntervalMs / 1000) * fps))
      : undefined;

  if (format === "webm") {
    const resolvedCrf =
      typeof crf === "number"
        ? Math.max(0, Math.min(63, Math.round(crf)))
        : draft
          ? 34
          : 24;
    args.push(
      "-c:v",
      "libvpx-vp9",
      "-pix_fmt",
      transparentBackground ? "yuva420p" : "yuv420p",
      "-b:v",
      typeof bitrate === "string" && bitrate.trim() ? bitrate.trim() : "0",
      "-crf",
      String(resolvedCrf),
      "-deadline",
      "realtime",
      "-cpu-used",
      draft ? "8" : "4",
      "-row-mt",
      "1",
      "-auto-alt-ref",
      "0"
    );
    if (gopFrames) {
      args.push("-g", String(gopFrames));
    }
    if (audioPath) {
      args.push("-c:a", "libopus", "-b:a", "128k", "-shortest");
    }
    args.push(outputPath);
  } else {
    const resolvedCrf =
      typeof crf === "number"
        ? Math.max(0, Math.min(51, Math.round(crf)))
        : draft
          ? 28
          : 18;
    args.push(
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      draft ? "ultrafast" : "veryfast"
    );
    if (typeof bitrate === "string" && bitrate.trim()) {
      args.push("-b:v", bitrate.trim());
    } else {
      args.push("-crf", String(resolvedCrf));
    }
    if (gopFrames) {
      args.push("-g", String(gopFrames), "-keyint_min", String(gopFrames));
    }
    args.push("-movflags", "+faststart");
    if (audioPath) {
      args.push("-c:a", "aac", "-b:a", "192k", "-shortest");
    }
    args.push(outputPath);
  }

  const proc = spawn("ffmpeg", args, {
    stdio: ["pipe", "ignore", "pipe"],
  });

  let stderr = "";
  let aborted = false;
  proc.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });

  const exitPromise = new Promise((resolve, reject) => {
    proc.on("error", (err) => {
      if (aborted) resolve();
      else reject(err);
    });
    proc.on("close", (code) => {
      if (aborted || code === 0) resolve();
      else
        reject(
          new Error(
            `FFmpeg exited with code ${code}.${stderr ? ` ${stderr.trim()}` : ""}`
          )
        );
    });
  });

  return {
    writeFrame(buf) {
      return new Promise((resolve, reject) => {
        if (!proc.stdin.writable) {
          reject(new Error("FFmpeg stdin is not writable."));
          return;
        }
        const ok = proc.stdin.write(buf, (err) => {
          if (err) reject(err);
        });
        if (ok) resolve();
        else proc.stdin.once("drain", resolve);
      });
    },
    async finish() {
      if (proc.stdin.writable) proc.stdin.end();
      await exitPromise;
    },
    abort() {
      aborted = true;
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    },
  };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const raw = await readStdin();
  const { baseUrl, config, outputPath, audioPath } = JSON.parse(raw);

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage",
    ],
  });

  const encoder = createFfmpegEncoder({
    fps: config.fps,
    format: config.format,
    transparentBackground: config.transparentBackground,
    outputPath,
    audioPath,
    draft: config.draft,
    crf: config.crf,
    bitrate: config.bitrate,
    keyframeIntervalMs: config.keyframeIntervalMs,
  });

  try {
    const context = await browser.newContext({
      viewport: { width: config.width, height: config.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    await page.goto(`${baseUrl}/render`, {
      waitUntil: "networkidle",
      timeout: 30000,
    });

    await page.waitForFunction(
      () => Boolean(window.__RUBIK_RENDER__?.isReady()),
      { timeout: 15000 }
    );

    const initInfo = await page.evaluate(
      (cfg) => window.__RUBIK_RENDER__.init(cfg),
      config
    );

    const durationMs = initInfo.totalDurationMs;
    const frameCount = Math.max(
      1,
      Math.ceil((durationMs / 1000) * config.fps)
    );

    const progressStep = Math.max(1, Math.min(15, Math.floor(frameCount / 20) || 1));

    for (let frame = 0; frame < frameCount; frame++) {
      const timeMs = (frame * 1000) / config.fps;
      await page.evaluate(
        (t) => window.__RUBIK_RENDER__.seekTo(t),
        timeMs
      );

      const png = await page.screenshot({
        type: "png",
        omitBackground: config.transparentBackground,
      });

      await encoder.writeFrame(png);

      if (
        frame === 0 ||
        frame === frameCount - 1 ||
        (frame + 1) % progressStep === 0
      ) {
        process.stdout.write(
          JSON.stringify({
            type: "progress",
            frame: frame + 1,
            totalFrames: frameCount,
          }) + "\n"
        );
      }
    }

    await encoder.finish();
    await context.close();

    process.stdout.write(
      JSON.stringify({ type: "done", ok: true, durationMs, frameCount }) + "\n"
    );
  } catch (err) {
    encoder.abort();
    throw err;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  process.stderr.write(
    (err instanceof Error ? err.stack || err.message : String(err)) + "\n"
  );
  process.exit(1);
});
