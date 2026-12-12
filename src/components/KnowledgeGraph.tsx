"use client";

import React, { useMemo, useState } from "react";
import {
  Download,
  FileCode2,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Check,
  Search,
} from "lucide-react";
import { GraphEdge, GraphNode, RepoGraphExport, NodeKind } from "@/lib/types";

interface KnowledgeGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  graphExport: RepoGraphExport;
}

const KIND_META: Record<
  NodeKind,
  { fill: string; stroke: string; label: string }
> = {
  repo: { fill: "#FAFAFA", stroke: "#A1A1AA", label: "Root" },
  entry: { fill: "#A3E635", stroke: "#BEF264", label: "Entry" },
  api: { fill: "#60A5FA", stroke: "#93C5FD", label: "API" },
  ui: { fill: "#C084FC", stroke: "#D8B4FE", label: "UI" },
  lib: { fill: "#71717A", stroke: "#A1A1AA", label: "Module" },
  config: { fill: "#FACC15", stroke: "#FDE047", label: "Config" },
  hotspot: { fill: "#F87171", stroke: "#FCA5A5", label: "Hotspot" },
};

export default function KnowledgeGraph({
  nodes,
  edges,
  graphExport,
}: KnowledgeGraphProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    nodes[0]?.id ?? null
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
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
    const width = 940;
    const height = 620;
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
      const ringRadius =
        node.kind === "hotspot"
          ? 135
          : idx % 3 === 0
          ? 165
          : idx % 3 === 1
          ? 215
          : 265;
      positions.set(node.id, {
        x: cx + Math.cos(angle) * ringRadius,
        y: cy + Math.sin(angle) * ringRadius,
      });
    });

    return { width, height, cx, cy, positions };
  }, [visibleNodes]);

  const activeFocusId = hoveredId ?? selectedId;

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? nodes[0] ?? null,
    [nodes, selectedId]
  );

  const hoveredNode = useMemo(
    () => (hoveredId ? nodes.find((n) => n.id === hoveredId) ?? null : null),
    [nodes, hoveredId]
  );

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id
    );
  }, [edges, selectedNode]);

  function handleDownloadGraph() {
    const blob = new Blob([JSON.stringify(graphExport, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${graphExport.repository.replace("/", "_")}.repolens-graph.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyGraph() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(graphExport, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-4">
      {/* Full-width Graph Panel */}
      <div className="rounded-[8px] border border-white/8 bg-[#111113] overflow-hidden">
        {/* Slim Top Toolbar inside panel */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-white/8 bg-[#111113]">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter path..."
                className="w-full rounded-[6px] border border-white/8 bg-[#0A0A0B] pl-8 pr-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#A3E635] focus:border-[#A3E635]"
              />
            </div>

            <select
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value as NodeKind | "all")}
              aria-label="Filter node type"
              className="rounded-[6px] border border-white/8 bg-[#0A0A0B] px-2.5 py-1.5 text-xs font-mono text-[#A1A1AA] focus:outline-none focus:ring-1 focus:ring-[#A3E635] focus:border-[#A3E635]"
            >
              <option value="all">ALL TYPES ({nodes.length})</option>
              {Object.entries(KIND_META)
                .filter(([k]) => k !== "repo")
                .map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label.toUpperCase()}
                  </option>
                ))}
            </select>
          </div>

          {/* Ghost Buttons */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}
              title="Zoom out"
              className="rounded-[6px] p-1.5 text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.06] focus:outline-none focus:ring-1 focus:ring-[#A3E635] transition"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-xs font-mono text-[#71717A] tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
              title="Zoom in"
              className="rounded-[6px] p-1.5 text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.06] focus:outline-none focus:ring-1 focus:ring-[#A3E635] transition"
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
              className="rounded-[6px] p-1.5 text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.06] focus:outline-none focus:ring-1 focus:ring-[#A3E635] transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-white/10 mx-1" />

            <button
              type="button"
              onClick={handleCopyGraph}
              className="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-xs font-mono text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.06] focus:outline-none focus:ring-1 focus:ring-[#A3E635] transition"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#A3E635]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copied ? "Copied" : "Copy JSON"}
            </button>

            <button
              type="button"
              onClick={handleDownloadGraph}
              className="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] hover:bg-white/[0.06] border border-white/10 hover:border-white/20 focus:outline-none focus:ring-1 focus:ring-[#A3E635] transition"
            >
              <Download className="w-3.5 h-3.5 text-[#A3E635]" />
              Export Graph JSON
            </button>
          </div>
        </div>

        {/* Graph Canvas */}
        <div className="relative dot-grid overflow-x-auto">
          {/* Hover File Path Tooltip */}
          {hoveredNode && (
            <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-[6px] border border-white/14 bg-[#111113]/95 px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA]">
              <span className="text-[#A3E635] mr-2">
                {KIND_META[hoveredNode.kind].label.toUpperCase()}
              </span>
              {hoveredNode.path}
              {hoveredNode.riskCount > 0 && (
                <span className="ml-2 text-[#F87171]">
                  ({hoveredNode.riskCount} risk)
                </span>
              )}
            </div>
          )}

          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full min-w-[680px] min-h-[420px] lg:min-h-[560px] h-auto select-none block"
          >
            <g
              transform={`translate(${layout.cx}, ${layout.cy}) scale(${zoom}) translate(${-layout.cx}, ${-layout.cy})`}
            >
              {/* Concentric rings */}
              <circle
                cx={layout.cx}
                cy={layout.cy}
                r={185}
                fill="none"
                stroke="rgba(255,255,255,0.05)"
                strokeDasharray="3 5"
              />
              <circle
                cx={layout.cx}
                cy={layout.cy}
                r={245}
                fill="none"
                stroke="rgba(255,255,255,0.05)"
                strokeDasharray="3 5"
              />

              {/* Edges */}
              {edges.map((edge, i) => {
                if (
                  !visibleIds.has(edge.source) ||
                  !visibleIds.has(edge.target)
                ) {
                  return null;
                }
                const from = layout.positions.get(edge.source);
                const to = layout.positions.get(edge.target);
                if (!from || !to) return null;

                const isHighlighted =
                  activeFocusId !== null &&
                  (edge.source === activeFocusId ||
                    edge.target === activeFocusId);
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
                          ? "#A3E635"
                          : "rgba(250,250,250,0.65)"
                        : "rgba(255,255,255,0.10)"
                    }
                    strokeWidth={isHighlighted ? 1.8 : 1}
                    strokeDasharray={isImport ? "4 3" : undefined}
                  />
                );
              })}

              {/* Nodes */}
              {visibleNodes.map((node) => {
                const pos = layout.positions.get(node.id);
                if (!pos) return null;
                const meta = KIND_META[node.kind];
                const isSelected = selectedNode?.id === node.id;
                const isHovered = hoveredId === node.id;
                const radius =
                  node.kind === "repo" ? 20 : node.riskCount > 0 ? 12 : 9.5;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedId(node.id)}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    className="cursor-pointer"
                  >
                    {(isSelected || isHovered) && (
                      <circle
                        r={radius + 5}
                        fill="none"
                        stroke="#A3E635"
                        strokeWidth={1.5}
                      />
                    )}
                    <circle
                      r={radius}
                      fill={meta.fill}
                      stroke={meta.stroke}
                      strokeWidth={1.5}
                    />
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      fill={isSelected || isHovered ? "#FAFAFA" : "#A1A1AA"}
                      fontSize={10}
                      fontFamily="var(--font-geist-mono), monospace"
                      fontWeight={isSelected ? 600 : 400}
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

        {/* Legend Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-white/8 bg-[#111113]">
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#A1A1AA]">
            {Object.entries(KIND_META).map(([kind, meta]) => (
              <button
                key={kind}
                type="button"
                onClick={() =>
                  kind !== "repo" &&
                  setFilterKind((prev) =>
                    prev === kind ? "all" : (kind as NodeKind)
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-[4px] px-1.5 py-0.5 transition ${
                  filterKind === kind
                    ? "bg-white/10 text-[#FAFAFA]"
                    : "hover:text-[#FAFAFA]"
                }`}
              >
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: meta.fill }}
                />
                <span>{meta.label}</span>
              </button>
            ))}
          </div>
          <span className="text-xs font-mono text-[#71717A]">
            {visibleNodes.length} nodes · {edges.length} edges
          </span>
        </div>
      </div>

      {/* Selected Node Inspector Strip */}
      {selectedNode && (
        <div className="rounded-[8px] border border-white/8 bg-[#111113] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileCode2 className="w-4 h-4 text-[#A3E635] shrink-0" />
              <span className="text-xs font-mono uppercase tracking-widest text-[#71717A] shrink-0">
                {KIND_META[selectedNode.kind].label}
              </span>
              <span className="text-sm font-mono text-[#FAFAFA] truncate">
                {selectedNode.path}
              </span>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono text-[#A1A1AA]">
              <span>LANG: {selectedNode.language || "—"}</span>
              <span>LINES: {selectedNode.lines ?? "—"}</span>
              <span
                className={`inline-flex items-center gap-1 ${
                  selectedNode.riskCount > 0
                    ? "text-[#F87171]"
                    : "text-[#A3E635]"
                }`}
              >
                {selectedNode.riskCount > 0 && (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                RISKS: {selectedNode.riskCount}
              </span>
            </div>
          </div>

          {connectedEdges.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {connectedEdges.slice(0, 14).map((edge, idx) => {
                const other =
                  edge.source === selectedNode.id ? edge.target : edge.source;
                const direction = edge.source === selectedNode.id ? "→" : "←";
                return (
                  <button
                    key={`${edge.source}-${edge.target}-${idx}`}
                    type="button"
                    onClick={() => setSelectedId(other)}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/8 hover:border-white/14 bg-[#0A0A0B] px-2.5 py-1 text-xs font-mono text-[#A1A1AA] hover:text-[#FAFAFA] focus:outline-none focus:ring-1 focus:ring-[#A3E635] transition"
                  >
                    <span>
                      {direction} {other.replace(/^repo:/, "")}
                    </span>
                    <span className="text-[11px] text-[#71717A]">
                      ({edge.relation})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
