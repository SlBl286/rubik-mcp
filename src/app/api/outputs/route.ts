import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, getSessionUser } from "@/lib/db";
import {
  buildOutputDownloadUrl,
  getPublicOriginFromHeaders,
} from "@/lib/render/downloadUrl";

export const runtime = "nodejs";

export interface OutputFileItem {
  name: string;
  kind: "video" | "image" | "json" | "other";
  ext: string;
  sizeBytes: number;
  modifiedAt: string;
  viewUrl: string;
  downloadUrl: string;
}

function classifyKind(ext: string): OutputFileItem["kind"] {
  if (ext === ".mp4" || ext === ".webm") return "video";
  if (ext === ".png" || ext === ".jpg" || ext === ".jpeg") return "image";
  if (ext === ".json") return "json";
  return "other";
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!getSessionUser(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const outputsDir = path.resolve(process.cwd(), "outputs");
  if (!fs.existsSync(outputsDir)) {
    return NextResponse.json({ files: [] });
  }

  const origin = getPublicOriginFromHeaders(
    request.headers,
    request.nextUrl.origin
  );
  const entries = fs.readdirSync(outputsDir, { withFileTypes: true });
  const files: OutputFileItem[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || entry.name === ".gitkeep") continue;
    const fullPath = path.join(outputsDir, entry.name);
    try {
      const stat = fs.statSync(fullPath);
      const ext = path.extname(entry.name).toLowerCase();
      files.push({
        name: entry.name,
        kind: classifyKind(ext),
        ext: ext.replace(".", ""),
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        viewUrl: `/api/outputs/${encodeURIComponent(entry.name)}`,
        downloadUrl: buildOutputDownloadUrl(fullPath, origin),
      });
    } catch {
      // skip unreadable file
    }
  }

  files.sort(
    (a, b) =>
      new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime()
  );

  return NextResponse.json({ files });
}
