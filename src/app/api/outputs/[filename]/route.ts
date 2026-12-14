import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, getSessionUser, getSetting } from "@/lib/db";

export const runtime = "nodejs";

const MIME_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
};

function isAuthorized(request: NextRequest): boolean {
  // 1. Browser session cookie
  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (getSessionUser(sessionToken)) {
    return true;
  }

  // 2. MCP API key via query param (?token=...) or header
  const expectedKey = getSetting("mcp_api_key");
  if (!expectedKey) return false;

  const queryToken = request.nextUrl.searchParams.get("token");
  const headerToken =
    request.headers.get("x-mcp-token") ??
    request.headers
      .get("authorization")
      ?.replace(/^Bearer\s+/i, "")
      .trim();

  return queryToken === expectedKey || headerToken === expectedKey;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { filename } = await context.params;
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename || safeName.includes("..")) {
    return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
  }

  const outputsDir = path.resolve(process.cwd(), "outputs");
  const fullPath = path.resolve(outputsDir, safeName);
  if (!fullPath.startsWith(outputsDir + path.sep)) {
    return NextResponse.json({ error: "Forbidden path" }, { status: 403 });
  }

  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const stat = fs.statSync(fullPath);
  const ext = path.extname(safeName).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const forceDownload = request.nextUrl.searchParams.get("download") === "1";

  const fileBuffer = fs.readFileSync(fullPath);

  return new NextResponse(fileBuffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(stat.size),
      "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!getSessionUser(sessionToken)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { filename } = await context.params;
  const safeName = path.basename(filename);
  if (
    !safeName ||
    safeName !== filename ||
    safeName.includes("..") ||
    safeName === ".gitkeep"
  ) {
    return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
  }

  const outputsDir = path.resolve(process.cwd(), "outputs");
  const fullPath = path.resolve(outputsDir, safeName);
  if (!fullPath.startsWith(outputsDir + path.sep)) {
    return NextResponse.json({ error: "Forbidden path" }, { status: 403 });
  }

  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  fs.unlinkSync(fullPath);
  return NextResponse.json({ ok: true, deleted: safeName });
}
