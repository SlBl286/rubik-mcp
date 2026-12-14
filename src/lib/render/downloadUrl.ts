import path from "node:path";
import { getSetting } from "@/lib/db";

export function resolvePublicBaseUrl(fallbackBaseUrl?: string): string {
  const configured =
    process.env.PUBLIC_BASE_URL ||
    process.env.RUBIK_PUBLIC_URL ||
    fallbackBaseUrl ||
    process.env.RUBIK_APP_URL ||
    "http://127.0.0.1:3000";

  return configured.replace(/\/$/, "");
}

export function buildOutputDownloadUrl(
  outputPath: string,
  fallbackBaseUrl?: string
): string {
  const baseUrl = resolvePublicBaseUrl(fallbackBaseUrl);
  const filename = encodeURIComponent(path.basename(outputPath));
  const token = getSetting("mcp_api_key");
  const query = token ? `?token=${encodeURIComponent(token)}` : "";
  return `${baseUrl}/api/outputs/${filename}${query}`;
}
