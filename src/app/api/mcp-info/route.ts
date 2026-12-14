import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  getDbPath,
  getSessionUser,
  getSetting,
  listRenderHistory,
  rotateMcpApiKey,
} from "@/lib/db";
import {
  cleanupOutputsDirectory,
  getCleanupStatus,
} from "@/lib/render/cleanup";
import {
  buildOutputDownloadUrl,
  getPublicOriginFromHeaders,
} from "@/lib/render/downloadUrl";

export const runtime = "nodejs";

const MCP_TOOLS = [
  {
    name: "preview_rubik_state",
    description:
      "Kiểm tra cú pháp WCA, đếm số move, ước lượng thời lượng và trả về trạng thái 6 mặt.",
  },
  {
    name: "list_rubik_presets",
    description:
      "Liệt kê preset có sẵn (shorts_speedsolve, shorts_tutorial, landscape_overlay).",
  },
  {
    name: "render_rubik_animation",
    description:
      "Xuất video 3D (.mp4 / .webm trong suốt), hỗ trợ góc máy theo phase/mốc ms, Idle clip, rung nhẹ, tiếng xoay, overlay hoặc .moves.json.",
  },
  {
    name: "render_rubik_image",
    description:
      "Xuất ảnh PNG (hỗ trợ nền trong suốt) hoặc JPEG tại bất kỳ mốc ms nào hoặc trạng thái cuối.",
  },
  {
    name: "export_rubik_timeline_json",
    description:
      "Xuất JSON timeline chính xác từng frame (startMs/endMs, startFrame/endFrame) cho agent edit khác mà không cần render video.",
  },
];

function buildMcpPayload(origin?: string) {
  const cwd = process.cwd().replace(/\\/g, "/");
  const serverScript = path
    .resolve(process.cwd(), "src", "mcp", "server.ts")
    .replace(/\\/g, "/");
  const outputsDir = path.resolve(process.cwd(), "outputs").replace(/\\/g, "/");
  const dbPath = getDbPath().replace(/\\/g, "/");
  const apiKey = getSetting("mcp_api_key") ?? "";
  const publicBase = (
    process.env.PUBLIC_BASE_URL ||
    origin ||
    "http://127.0.0.1:3000"
  ).replace(/\/$/, "");
  const mcpEndpointUrl = `${publicBase}/api/mcp`;

  const mcpConfigJson = {
    mcpServers: {
      "rubik-mcp": {
        serverUrl: mcpEndpointUrl,
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      },
    },
  };

  const history = listRenderHistory(25).map((item) => ({
    ...item,
    downloadUrl: buildOutputDownloadUrl(item.outputPath, origin),
    movesJsonDownloadUrl: item.movesJsonPath
      ? buildOutputDownloadUrl(item.movesJsonPath, origin)
      : null,
  }));

  return {
    serverName: "rubik-mcp",
    transport: "streamable-http",
    mcpEndpointUrl,
    command: `bun run ${serverScript}`,
    cwd,
    serverScript,
    outputsDir,
    dbPath,
    apiKey,
    mcpConfigJson,
    tools: MCP_TOOLS,
    cleanup: getCleanupStatus(),
    history,
  };
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = getSessionUser(token);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const publicOrigin = getPublicOriginFromHeaders(
    request.headers,
    request.nextUrl.origin
  );
  return NextResponse.json(buildMcpPayload(publicOrigin));
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = getSessionUser(token);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { action?: string };
  if (body.action === "rotate_key") {
    rotateMcpApiKey();
  } else if (body.action === "cleanup_outputs") {
    cleanupOutputsDirectory();
  }

  const publicOrigin = getPublicOriginFromHeaders(
    request.headers,
    request.nextUrl.origin
  );
  return NextResponse.json(buildMcpPayload(publicOrigin));
}
