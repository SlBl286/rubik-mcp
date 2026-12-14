import { NextRequest, NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getSetting } from "@/lib/db";
import { getPublicOriginFromHeaders } from "@/lib/render/downloadUrl";
import { createRubikMcpServer } from "@/mcp/registerTools";

export const runtime = "nodejs";
export const maxDuration = 300;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, x-mcp-token, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id",
};

function isValidMcpAuth(request: NextRequest): boolean {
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

function attachCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function handleMcpRequest(request: NextRequest): Promise<Response> {
  if (!isValidMcpAuth(request)) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message:
            "Unauthorized: provide valid MCP token via Authorization: Bearer <token>, x-mcp-token header, or ?token=<token>.",
        },
        id: null,
      },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const publicOrigin = getPublicOriginFromHeaders(
    request.headers,
    request.nextUrl.origin
  );

  const server = createRubikMcpServer({
    baseUrl: "http://127.0.0.1:3000",
    publicBaseUrl: publicOrigin,
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    return attachCors(response);
  } finally {
    await transport.close();
    await server.close();
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: NextRequest) {
  return handleMcpRequest(request);
}

export async function GET(request: NextRequest) {
  return handleMcpRequest(request);
}

export async function DELETE(request: NextRequest) {
  return handleMcpRequest(request);
}
