"use client";

import React, { useMemo, useState } from "react";
import {
  Download,
  FileCode2,
  AlertTriangle,
  GitBranch,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Check,
  Search,
} from "lucide-react";
import { GraphEdge, GraphNode, GraphifyExport, NodeKind } from "@/lib/types";

interface KnowledgeGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  graphifyExport: GraphifyExport;
}

const KIND_COLORS: Record<NodeKind, { fill: string; stroke: string; label: string }> = {
  repo: { fill: "#6366f1", stroke: "#a5b4fc", label: "Repository Root" },
  entry: { fill: "#10b981", stroke: "#6ee7b7", label: "Entrypoint" },
  api: { fill: "#0ea5e9", stroke: "#7dd3fc", label: "API / Route" },
  ui: { fill: "#8b5cf6", stroke: "#c4b5fd", label: "UI Component" },
  lib: { fill: "#64748b", stroke: "#cbd5e1", label: "Library / Module" },
  config: { fill: "#f59e0b", stroke: "#fcd34d", label: "Config / Manifest" },
  hotspot: { fill: "#ef4444", stroke: "#fca5a5", label: "Security Hotspot" },
};

export default function KnowledgeGraph({
  nodes,
  edges,
  graphifyExport,
}: KnowledgeGraphProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    nodes[0]?.id ?? null
  );
  const [zoom, setZoom] = useState(1);
  const [filterKind, setFilterKind] = useState<NodeKind | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);

  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes.filter((n) => {
      if (n.kind === "repo") return true;
      if (filterKind !== "all" && n.kind !== filterKind) return false;
      if (q && !n.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [nodes, filterKind, searchQuery]);

  const visibleIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const layout = useMemo(() => {
    const width = 840;
    const height = 540;
    const cx = width / 2;
    const cy = height / 2;

    const positions = new Map<string, { x: number; y: number }>();
    const repoNode = visibleNodes.find((n) => n.kind === "repo");
    const otherNodes = visibleNodes.filter((n) => n.kind !== "repo");

    if (repoNode) {
      positions.set(repoNode.id, { x: cx, y: cy });
    }

    const total = Math.max(otherNodes.length, 1);
    otherNodes.forEach((node, idx) => {
      const angle = (idx / total) * Math.PI * 2 - Math.PI / 2;
      const ringRadius = node.kind === "hotspot" ? 140 : idx % 2 === 0 ? 165 : 225;
      positions.set(node.id, {
        x: cx + Math.cos(angle) * ringRadius,
        y: cy + Math.sin(angle) * ringRadius,
      });
    });

    return { width, height, cx, cy, positions };
  }, [visibleNodes]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? nodes[0] ?? null,
    [nodes, selectedId]
  );

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id
    );
  }, [edges, selectedNode]);

  function handleDownloadGraphify() {
    const blob = new Blob([JSON.stringify(graphifyExport, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${graphifyExport.repository.replace("/", "_")}.graphify.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyGraphify() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(graphifyExport, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl border border-slate-800/90 bg-slate-950/90 p-4 shadow-xl shadow-black/30">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Repository Knowledge Graph
            </h3>
            <span className="text-xs text-slate-400">
              ({visibleNodes.length}/{nodes.length} nodes · {edges.length} edges)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyGraphify}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400" />
              )}
              {copied ? "Copied" : "Copy JSON"}
            </button>
            <button
              type="button"
              onClick={handleDownloadGraphify}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export Graphify
            </button>
          </div>
        </div>

        {/* Filter + Search + Zoom Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter nodes by path…"
              className="w-full rounded-lg border border-slate-800 bg-slate-900/90 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value as NodeKind | "all")}
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">All node types</option>
              {Object.entries(KIND_COLORS)
                .filter(([k]) => k !== "repo")
                .map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
            </select>

            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}
                title="Zoom out"
                className="p-1 text-slate-300 hover:text-white"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-[11px] text-slate-400 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
                title="Zoom in"
                className="p-1 text-slate-300 hover:text-white"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setFilterKind("all");
                  setSearchQuery("");
                }}
                title="Reset view"
                className="p-1 text-slate-300 hover:text-white border-l border-slate-800 ml-0.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-800/80 bg-[radial-gradient(circle_at_center,_rgba(99,102,241,0.10)_0%,_rgba(15,23,42,0.95)_70%)]">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full h-auto select-none"
          >
            <defs>
              <pattern id="gridDots" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="0.8" fill="#1e293b" />
              </pattern>
            </defs>
            <rect width={layout.width} height={layout.height} fill="url(#gridDots)" />

            <g
              transform={`translate(${layout.cx}, ${layout.cy}) scale(${zoom}) translate(${-layout.cx}, ${-layout.cy})`}
            >
              {/* Concentric guide rings */}
              <circle
                cx={layout.cx}
                cy={layout.cy}
                r={155}
                fill="none"
                stroke="#1e293b"
                strokeDasharray="3 5"
              />
              <circle
                cx={layout.cx}
                cy={layout.cy}
                r={225}
                fill="none"
                stroke="#1e293b"
                strokeDasharray="3 5"
              />

              {/* Edges */}
              {edges.map((edge, i) => {
                if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) {
                  return null;
                }
                const from = layout.positions.get(edge.source);
                const to = layout.positions.get(edge.target);
                if (!from || !to) return null;
                const isHighlighted =
                  selectedNode &&
                  (edge.source === selectedNode.id || edge.target === selectedNode.id);
                const isImport = edge.relation === "imports";
                return (
                  <line
                    key={`${edge.source}-${edge.target}-${i}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={
                      isHighlighted
                        ? isImport
                          ? "#38bdf8"
                          : "#818cf8"
                        : "#334155"
                    }
                    strokeWidth={isHighlighted ? 2.2 : 1}
                    strokeDasharray={isImport ? "4 3" : undefined}
                    strokeOpacity={isHighlighted ? 0.95 : 0.4}
                  />
                );
              })}

              {/* Nodes */}
              {visibleNodes.map((node) => {
                const pos = layout.positions.get(node.id);
                if (!pos) return null;
                const style = KIND_COLORS[node.kind];
                const isSelected = selectedNode?.id === node.id;
                const radius = node.kind === "repo" ? 25 : node.riskCount > 0 ? 15 : 12;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedId(node.id)}
                    className="cursor-pointer group"
                  >
                    {node.riskCount > 0 && node.kind !== "repo" && (
                      <circle
                        r={radius + 5}
                        fill="#ef4444"
                        fillOpacity={0.18}
                      />
                    )}
                    {isSelected && (
                      <circle
                        r={radius + 7}
                        fill="none"
                        stroke="#f8fafc"
                        strokeWidth={1.75}
                        strokeOpacity={0.85}
                      />
                    )}
                    <circle
                      r={radius}
                      fill={style.fill}
                      stroke={style.stroke}
                      strokeWidth={2}
                      fillOpacity={0.92}
                    />
                    {node.riskCount > 0 && node.kind !== "repo" && (
                      <circle
                        cx={radius - 2}
                        cy={-radius + 2}
                        r={5.5}
                        fill="#ef4444"
                        stroke="#0f172a"
                        strokeWidth={1.5}
                      />
                    )}
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      fill={isSelected ? "#ffffff" : "#cbd5e1"}
                      fontSize={10}
                      fontWeight={isSelected ? 700 : 500}
                    >
                      {node.label.length > 18
                        ? `${node.label.slice(0, 16)}…`
                        : node.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-400">
          {Object.entries(KIND_COLORS).map(([kind, meta]) => (
            <button
              key={kind}
              type="button"
              onClick={() =>
                kind !== "repo" &&
                setFilterKind((prev) =>
                  prev === kind ? "all" : (kind as NodeKind)
                )
              }
              className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition ${
                filterKind === kind ? "bg-slate-800 text-white" : "hover:text-slate-200"
              }`}
            >
              <span
                className="inline-block w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: meta.fill }}
              />
              <span>{meta.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Node Inspector */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-950/90 p-4 flex flex-col gap-3 shadow-xl shadow-black/30">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
          <FileCode2 className="w-4 h-4 text-indigo-400" />
          <h3 className="text-sm font-semibold text-slate-100">Node Inspector</h3>
        </div>

        {selectedNode ? (
          <>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">
                {KIND_COLORS[selectedNode.kind].label}
              </div>
              <div className="text-sm font-semibold text-white break-all mt-0.5 font-mono">
                {selectedNode.path}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                <div className="text-slate-400 text-[11px]">Language</div>
                <div className="font-medium text-slate-100 mt-0.5 truncate">
                  {selectedNode.language || "—"}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                <div className="text-slate-400 text-[11px]">Lines</div>
                <div className="font-medium text-slate-100 mt-0.5">
                  {selectedNode.lines ?? "—"}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 p-2.5 border border-slate-800">
                <div className="text-slate-400 text-[11px]">Risks</div>
                <div
                  className={`font-medium mt-0.5 flex items-center gap-1 ${
                    selectedNode.riskCount > 0 ? "text-rose-400" : "text-emerald-400"
                  }`}
                >
                  {selectedNode.riskCount > 0 && (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {selectedNode.riskCount}
                </div>
              </div>
            </div>

            {selectedNode.summary && (
              <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/70 p-3 rounded-lg border border-slate-800">
                {selectedNode.summary}
              </p>
            )}

            <div className="flex-1 flex flex-col min-h-0">
              <div className="text-xs font-medium text-slate-300 mb-1.5">
                Connected Edges ({connectedEdges.length})
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {connectedEdges.map((edge, idx) => {
                  const other =
                    edge.source === selectedNode.id ? edge.target : edge.source;
                  const direction =
                    edge.source === selectedNode.id ? "→" : "←";
                  return (
                    <button
                      key={`${edge.source}-${edge.target}-${idx}`}
                      type="button"
                      onClick={() => setSelectedId(other)}
                      className="w-full text-left text-xs rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 px-2.5 py-2 text-slate-300 transition flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-mono text-[11px]">
                        {direction} {other.replace(/^repo:/, "")}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 shrink-0">
                        {edge.relation}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-400">Click any node to inspect.</p>
        )}
      </div>
    </div>
  );
}
