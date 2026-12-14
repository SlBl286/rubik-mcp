import { chromium } from "playwright";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const raw = await readStdin();
  const {
    baseUrl,
    config,
    timeMs,
    atEnd,
    imageFormat,
    quality,
    outputPath,
  } = JSON.parse(raw);

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage",
    ],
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

    const targetTimeMs = atEnd
      ? initInfo.totalDurationMs
      : Math.max(0, Math.min(initInfo.totalDurationMs, Number(timeMs) || 0));

    await page.evaluate(
      (t) => window.__RUBIK_RENDER__.seekTo(t),
      targetTimeMs
    );

    const type = imageFormat === "jpeg" ? "jpeg" : "png";
    await page.screenshot({
      path: outputPath,
      type,
      quality: type === "jpeg" ? quality ?? 92 : undefined,
      omitBackground: type === "png" && Boolean(config.transparentBackground),
    });

    await context.close();

    process.stdout.write(
      JSON.stringify({
        ok: true,
        timeMs: targetTimeMs,
        durationMs: initInfo.totalDurationMs,
      }) + "\n"
    );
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
