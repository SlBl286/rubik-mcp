import fs from "node:fs";
import path from "node:path";
import { clearRenderHistory, getSetting, setSetting } from "@/lib/db";

const PRESERVED_FILES = new Set([".gitkeep"]);

export interface CleanupResult {
  deletedCount: number;
  freedBytes: number;
  ranAt: string;
}

export function cleanupOutputsDirectory(
  outputsDir = path.resolve(process.cwd(), "outputs")
): CleanupResult {
  let deletedCount = 0;
  let freedBytes = 0;

  if (fs.existsSync(outputsDir)) {
    const entries = fs.readdirSync(outputsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || PRESERVED_FILES.has(entry.name)) {
        continue;
      }
      const fullPath = path.join(outputsDir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        fs.unlinkSync(fullPath);
        deletedCount += 1;
        freedBytes += stat.size;
      } catch {
        // Skip files currently locked/being written
      }
    }
  }

  try {
    clearRenderHistory();
  } catch {
    // non-fatal
  }

  const ranAt = new Date().toISOString();
  try {
    setSetting("last_cleanup_at", ranAt);
    setSetting("last_cleanup_count", String(deletedCount));
  } catch {
    // non-fatal
  }

  return { deletedCount, freedBytes, ranAt };
}

export function getCleanupStatus(): {
  schedule: string;
  lastCleanupAt: string | null;
  lastCleanupCount: number;
} {
  return {
    schedule: "00:00 hàng ngày",
    lastCleanupAt: getSetting("last_cleanup_at"),
    lastCleanupCount: Number(getSetting("last_cleanup_count") ?? 0),
  };
}

function msUntilNextMidnight(now = new Date()): number {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

const globalFlag = globalThis as unknown as {
  __RUBIK_CLEANUP_SCHEDULER_STARTED__?: boolean;
};

export function startMidnightCleanupScheduler(): void {
  if (globalFlag.__RUBIK_CLEANUP_SCHEDULER_STARTED__) {
    return;
  }
  globalFlag.__RUBIK_CLEANUP_SCHEDULER_STARTED__ = true;

  const scheduleNext = () => {
    const delayMs = msUntilNextMidnight();
    const timer = setTimeout(() => {
      try {
        const res = cleanupOutputsDirectory();
        console.log(
          `[rubik-mcp] Midnight cleanup finished at ${res.ranAt}: deleted ${res.deletedCount} files (${res.freedBytes} bytes).`
        );
      } catch (err) {
        console.error("[rubik-mcp] Midnight cleanup error:", err);
      } finally {
        scheduleNext();
      }
    }, delayMs);

    if (typeof timer.unref === "function") {
      timer.unref();
    }
  };

  scheduleNext();
}
