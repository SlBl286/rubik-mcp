import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, getSessionUser, getSetting } from "@/lib/db";
import { getRenderJobStatus } from "@/lib/render";

export const runtime = "nodejs";

function isAuthorized(request: NextRequest): boolean {
  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (getSessionUser(sessionToken)) return true;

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
  context: { params: Promise<{ jobId: string }> }
) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId } = await context.params;
  const job = getRenderJobStatus(jobId);
  if (!job) {
    return NextResponse.json(
      { error: `Render job not found: ${jobId}` },
      { status: 404 }
    );
  }

  return NextResponse.json({
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    currentFrame: job.currentFrame,
    totalFrames: job.totalFrames,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    ...(job.result ? { result: job.result } : {}),
    ...(job.error ? { error: job.error } : {}),
  });
}
