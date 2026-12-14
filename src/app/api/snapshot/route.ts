import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, getSessionUser } from "@/lib/db";
import {
  getPublicOriginFromHeaders,
  renderRubikImage,
  type RenderImageInput,
} from "@/lib/render";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!getSessionUser(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as RenderImageInput;
    const publicOrigin = getPublicOriginFromHeaders(
      request.headers,
      request.nextUrl.origin
    );

    const result = await renderRubikImage(body, {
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
