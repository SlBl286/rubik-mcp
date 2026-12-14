"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Copy,
  Check,
  Plug,
  RefreshCw,
  Database,
  Wrench,
  History,
  Film,
  Camera,
} from "lucide-react";

interface McpInfoPayload {
  serverName: string;
  transport: string;
  mcpEndpointUrl: string;
  command: string;
  cwd: string;
  serverScript: string;
  outputsDir: string;
  dbPath: string;
  apiKey: string;
  mcpConfigJson: Record<string, unknown>;
  tools: Array<{ name: string; description: string }>;
  cleanup?: {
    schedule: string;
    lastCleanupAt: string | null;
    lastCleanupCount: number;
  };
  history: Array<{
    id: number;
    kind: "video" | "image";
    outputPath: string;
    downloadUrl: string;
    movesJsonPath: string | null;
    movesJsonDownloadUrl: string | null;
    width: number;
    height: number;
    durationMs: number | null;
    format: string;
    source: "web" | "mcp";
    createdAt: string;
  }>;
}

interface McpConnectModalProps {
  open: boolean;
  onClose: () => void;
}

export const McpConnectModal: React.FC<McpConnectModalProps> = ({
  open,
  onClose,
}) => {
  const [info, setInfo] = useState<McpInfoPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const loadInfo = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mcp-info");
      if (res.ok) {
        setInfo(await res.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadInfo();
    }
  }, [open]);

  if (!open) return null;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRotateKey = async () => {
    setRotating(true);
    try {
      const res = await fetch("/api/mcp-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate_key" }),
      });
      if (res.ok) {
        setInfo(await res.json());
      }
    } finally {
      setRotating(false);
    }
  };

  const handleCleanupNow = async () => {
    setCleaning(true);
    try {
      const res = await fetch("/api/mcp-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cleanup_outputs" }),
      });
      if (res.ok) {
        setInfo(await res.json());
      }
    } finally {
      setCleaning(false);
    }
  };

  const configString = info
    ? JSON.stringify(info.mcpConfigJson, null, 2)
    : "";

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
              <Plug className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                Kết nối MCP Server &amp; Lịch sử SQLite
              </h2>
              <p className="text-xs text-slate-400">
                Copy cấu hình bên dưới dán vào Antigravity / Claude Desktop / Cursor
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {loading && !info ? (
            <div className="text-sm text-slate-400 py-8 text-center">
              Đang tải thông tin kết nối MCP...
            </div>
          ) : info ? (
            <>
              {/* 1. mcp_config.json (Streamable HTTP) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    1. Cấu hình mcp_config.json (Streamable HTTP)
                  </h3>
                  <button
                    onClick={() => copyText("config", configString)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    {copiedKey === "config" ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Đã copy!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy JSON
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-200 overflow-x-auto">
                  {configString}
                </pre>
              </div>

              {/* 2. Paths & MCP Key (SQLite) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="text-slate-400 font-medium">
                    MCP HTTP Endpoint (Streamable HTTP)
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-emerald-300 break-all">
                      {info.mcpEndpointUrl}
                    </code>
                    <button
                      onClick={() => copyText("endpoint", info.mcpEndpointUrl)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0 cursor-pointer"
                    >
                      {copiedKey === "endpoint" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="text-slate-400 font-medium">
                    Thư mục xuất video / ảnh / JSON
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-slate-200 break-all">
                      {info.outputsDir}
                    </code>
                    <button
                      onClick={() => copyText("out", info.outputsDir)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0 cursor-pointer"
                    >
                      {copiedKey === "out" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="text-slate-400 font-medium flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-indigo-400" />
                    SQLite Database
                  </div>
                  <code className="font-mono text-slate-300 break-all block">
                    {info.dbPath}
                  </code>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 font-medium">
                      MCP Token (lưu trong SQLite)
                    </span>
                    <button
                      onClick={handleRotateKey}
                      disabled={rotating}
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${rotating ? "animate-spin" : ""}`}
                      />
                      Đổi key
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-amber-200 break-all">
                      {info.apiKey}
                    </code>
                    <button
                      onClick={() => copyText("apikey", info.apiKey)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0 cursor-pointer"
                    >
                      {copiedKey === "apikey" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* 3. Exposed MCP Tools */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-indigo-400" />
                  2. Danh sách MCP Tools ({info.tools.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {info.tools.map((tool) => (
                    <div
                      key={tool.name}
                      className="p-3 rounded-xl bg-slate-950/70 border border-slate-800"
                    >
                      <div className="font-mono text-xs font-bold text-indigo-300">
                        {tool.name}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {tool.description}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Render History from SQLite */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-indigo-400" />
                      3. Lịch sử Render gần đây ({info.history.length})
                    </h3>
                    {info.cleanup && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Tự động dọn thư mục export lúc{" "}
                        <span className="text-slate-300 font-medium">
                          {info.cleanup.schedule}
                        </span>
                        {info.cleanup.lastCleanupAt
                          ? ` • Lần gần nhất: ${new Date(
                              info.cleanup.lastCleanupAt
                            ).toLocaleString()} (${info.cleanup.lastCleanupCount} file)`
                          : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleCleanupNow}
                      disabled={cleaning}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 cursor-pointer disabled:opacity-50"
                    >
                      {cleaning ? "Đang dọn..." : "Dọn ngay"}
                    </button>
                    <button
                      onClick={loadInfo}
                      className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Làm mới
                    </button>
                  </div>
                </div>

                {info.history.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 text-xs text-slate-500 text-center">
                    Chưa có file nào được render.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {info.history.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            {item.kind === "video" ? (
                              <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                            ) : (
                              <Camera className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                            <span className="font-mono text-slate-200 truncate">
                              {item.outputPath}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                            <span className="uppercase">{item.source}</span>
                            <span>•</span>
                            <span>
                              {item.width}×{item.height} ({item.format})
                            </span>
                            {item.movesJsonPath && (
                              <>
                                <span>•</span>
                                <span className="text-indigo-300">+ JSON</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={`${item.downloadUrl}&download=1`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-[11px] font-semibold text-emerald-200"
                          >
                            Tải
                          </a>
                          {item.movesJsonDownloadUrl && (
                            <a
                              href={`${item.movesJsonDownloadUrl}&download=1`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-[11px] font-semibold text-indigo-200"
                            >
                              JSON
                            </a>
                          )}
                          <button
                            onClick={() =>
                              copyText(`hist-${item.id}`, item.downloadUrl)
                            }
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                            title="Copy link tải (kèm MCP token)"
                          >
                            {copiedKey === `hist-${item.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
