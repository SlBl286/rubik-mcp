import path from "node:path";
import { getSetting } from "@/lib/db";

/**
 * Resolve the public origin of an incoming Next.js request behind Cloudflare Tunnel / reverse proxy.
 */
export function getPublicOriginFromHeaders(
  headers: Headers,
  fallbackOrigin: string
): string {
  const forwardedHost =
    headers.get("x-forwarded-host") ?? headers.get("host");
  const forwardedProto = headers.get("x-forwarded-proto") ?? "https";
  if (forwardedHost) {
    return `${forwardedProto.split(",")[0].trim()}://${forwardedHost.split(",")[0].trim()}`;
  }
  return fallbackOrigin;
}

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
