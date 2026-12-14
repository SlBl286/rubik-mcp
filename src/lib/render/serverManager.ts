import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export interface RenderServerHandle {
  baseUrl: string;
  cleanup: () => Promise<void>;
}

async function isRenderRouteUp(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/system`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = (await res.json()) as { app?: string };
    return data.app === "rubik-mcp";
  } catch {
    return false;
  }
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error("Failed to acquire a free port")));
      }
    });
  });
}

async function waitForServer(
  baseUrl: string,
  timeoutMs = 30000
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isRenderRouteUp(baseUrl)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for Next.js render server at ${baseUrl}/render`
  );
}

export async function ensureRenderServer(
  preferredBaseUrl?: string
): Promise<RenderServerHandle> {
  const candidates = [
    preferredBaseUrl,
    process.env.RUBIK_APP_URL,
    "http://127.0.0.1:3000",
  ].filter((u): u is string => Boolean(u));

  for (const url of candidates) {
    if (await isRenderRouteUp(url)) {
      return {
        baseUrl: url.replace(/\/$/, ""),
        cleanup: async () => {},
      };
    }
  }

  // Spawn an isolated Next.js server (prefer production `next start` if built, else `next dev`)
  const projectRoot = process.cwd();
  const hasProdBuild = fs.existsSync(
    path.join(projectRoot, ".next", "BUILD_ID")
  );
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const nextBin = path.join(
    projectRoot,
    "node_modules",
    "next",
    "dist",
    "bin",
    "next"
  );

  const args = hasProdBuild
    ? [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)]
    : [nextBin, "dev", "-H", "127.0.0.1", "-p", String(port)];

  const child: ChildProcess = spawn(process.execPath, args, {
    cwd: projectRoot,
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: hasProdBuild ? "production" : "development",
    },
  });

  try {
    await waitForServer(baseUrl, 45000);
  } catch (err) {
    try {
      child.kill();
    } catch {
      // ignore
    }
    throw err;
  }

  return {
    baseUrl,
    cleanup: async () => {
      try {
        child.kill();
      } catch {
        // ignore
      }
    },
  };
}
