import { NextResponse } from "next/server";
import { checkFfmpeg } from "@/lib/render/ffmpeg";

export const runtime = "nodejs";

export async function GET() {
  const status = checkFfmpeg();
  return NextResponse.json({
    app: "rubik-mcp",
    ffmpegAvailable: status.available,
    version: status.version,
    message: status.installHint,
  });
}
