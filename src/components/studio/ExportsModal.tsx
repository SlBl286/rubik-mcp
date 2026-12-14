"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  FolderOpen,
  Film,
  Camera,
  FileJson,
  Download,
  Copy,
  Check,
  Trash2,
  RefreshCw,
} from "lucide-react";

interface OutputFileItem {
  name: string;
  kind: "video" | "image" | "json" | "other";
  ext: string;
  sizeBytes: number;
  modifiedAt: string;
  viewUrl: string;
  downloadUrl: string;
}

interface ExportsModalProps {
  open: boolean;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExportsModal: React.FC<ExportsModalProps> = ({
  open,
  onClose,
}) => {
  const [files, setFiles] = useState<OutputFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "video" | "image" | "json">(
    "all"
  );
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [jsonPreview, setJsonPreview] = useState<string | null>(null);
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [deletingName, setDeletingName] = useState<string | null>(null);

  const loadFiles = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/outputs");
      if (res.ok) {
        const data = (await res.json()) as { files: OutputFileItem[] };
        setFiles(data.files);
        if (data.files.length > 0) {
          setSelectedName((prev) =>
            prev && data.files.some((f) => f.name === prev)
              ? prev
              : data.files[0].name
          );
        } else {
          setSelectedName(null);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadFiles();
    }
  }, [open]);

  const filteredFiles = useMemo(() => {
    if (filter === "all") return files;
    return files.filter((f) => f.kind === filter);
  }, [files, filter]);

  const selectedFile = useMemo(
    () =>
      filteredFiles.find((f) => f.name === selectedName) ??
      filteredFiles[0] ??
      null,
    [filteredFiles, selectedName]
  );

  useEffect(() => {
    if (!selectedFile || selectedFile.kind !== "json") {
      setJsonPreview(null);
      return;
    }
    let cancelled = false;
    fetch(selectedFile.viewUrl)
      .then((r) => r.text())
      .then((text) => {
        if (!cancelled) setJsonPreview(text);
      })
      .catch(() => {
        if (!cancelled) setJsonPreview("Không đọc được nội dung JSON.");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFile]);

  if (!open) return null;

  const copyLink = async (file: OutputFileItem) => {
    try {
      await navigator.clipboard.writeText(file.downloadUrl);
      setCopiedName(file.name);
      setTimeout(() => setCopiedName(null), 1800);
    } catch {
      // ignore
    }
  };

  const deleteFile = async (file: OutputFileItem) => {
    setDeletingName(file.name);
    try {
      const res = await fetch(file.viewUrl, { method: "DELETE" });
      if (res.ok) {
        await loadFiles();
      }
    } finally {
      setDeletingName(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-6xl h-[86vh] rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                File đã xuất ({files.length})
              </h2>
              <p className="text-xs text-slate-400">
                Xem trực tiếp video, ảnh, JSON từ thư mục ./outputs/ và copy link cho MCP
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadFiles}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Làm mới
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Left File List + Right Preview */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          {/* Left Pane */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col min-h-0">
            {/* Filter Tabs */}
            <div className="p-3 border-b border-slate-800 flex items-center gap-1.5 text-xs shrink-0">
              {(
                [
                  ["all", "Tất cả"],
                  ["video", "Video"],
                  ["image", "Ảnh"],
                  ["json", "JSON"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                    filter === key
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-950 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {loading && files.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-10">
                  Đang tải danh sách file...
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-10">
                  Chưa có file nào trong mục này.
                </div>
              ) : (
                filteredFiles.map((file) => {
                  const isSelected = selectedFile?.name === file.name;
                  return (
                    <div
                      key={file.name}
                      onClick={() => setSelectedName(file.name)}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? "bg-indigo-500/15 border-indigo-400/60"
                          : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {file.kind === "video" ? (
                            <Film className="w-4 h-4 text-indigo-400 shrink-0" />
                          ) : file.kind === "image" ? (
                            <Camera className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <FileJson className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                          <span className="font-mono text-xs text-slate-100 truncate">
                            {file.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                          <span>{formatBytes(file.sizeBytes)}</span>
                          <span>•</span>
                          <span>
                            {new Date(file.modifiedAt).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteFile(file);
                        }}
                        disabled={deletingName === file.name}
                        className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 shrink-0 cursor-pointer"
                        title="Xóa file"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Preview */}
          <div className="lg:col-span-7 flex flex-col min-h-0 bg-slate-950/60">
            {selectedFile ? (
              <>
                <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-slate-100 truncate">
                      {selectedFile.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatBytes(selectedFile.sizeBytes)} •{" "}
                      {selectedFile.ext.toUpperCase()}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => copyLink(selectedFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      {copiedName === selectedFile.name ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Đã copy link
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy link MCP
                        </>
                      )}
                    </button>

                    <a
                      href={`${selectedFile.viewUrl}?download=1`}
                      download={selectedFile.name}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Tải về
                    </a>
                  </div>
                </div>

                <div className="flex-1 min-h-0 p-5 flex items-center justify-center overflow-auto">
                  {selectedFile.kind === "video" ? (
                    <div className="max-h-full max-w-full rounded-2xl overflow-hidden border border-slate-800 checkerboard-bg flex items-center justify-center">
                      <video
                        key={selectedFile.viewUrl}
                        src={selectedFile.viewUrl}
                        controls
                        playsInline
                        loop
                        className="max-h-[64vh] max-w-full object-contain"
                      />
                    </div>
                  ) : selectedFile.kind === "image" ? (
                    <div className="max-h-full max-w-full rounded-2xl overflow-hidden border border-slate-800 checkerboard-bg flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        key={selectedFile.viewUrl}
                        src={selectedFile.viewUrl}
                        alt={selectedFile.name}
                        className="max-h-[64vh] max-w-full object-contain"
                      />
                    </div>
                  ) : selectedFile.kind === "json" ? (
                    <pre className="w-full h-full p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-200 overflow-auto">
                      {jsonPreview ?? "Đang tải JSON..."}
                    </pre>
                  ) : (
                    <div className="text-xs text-slate-400">
                      Không hỗ trợ xem trước định dạng này. Hãy bấm Tải về.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
                Chọn một file bên trái để xem trước
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
