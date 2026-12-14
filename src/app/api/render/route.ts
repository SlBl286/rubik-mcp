import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, getSessionUser } from "@/lib/db";
import {
  getPublicOriginFromHeaders,
  renderRubikAnimation,
} from "@/lib/render";
import type { RenderJobConfig } from "@/lib/rubik";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!getSessionUser(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Partial<RenderJobConfig>;
    const publicOrigin = getPublicOriginFromHeaders(
      request.headers,
      request.nextUrl.origin
    );

    const result = await renderRubikAnimation(body, {
      baseUrl: "http://127.0.0.1:3000",
      publicBaseUrl: publicOrigin,
      source: "web",
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
