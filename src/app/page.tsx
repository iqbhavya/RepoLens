"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ScanSearch,
  GitBranch,
  ExternalLink,
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Send,
  Loader2,
} from "lucide-react";
import KnowledgeGraph from "@/components/KnowledgeGraph";
import MarkdownView from "@/components/MarkdownView";
import { ChatMessage, RepoAnalysis, Severity } from "@/lib/types";

const EXAMPLE_REPOS = [
  "expressjs/express",
  "pallets/flask",
  "fastapi/fastapi",
  "iqbhavya/ContriFlow",
];

const QUICK_PROMPTS = [
  "How does auth work?",
  "Where are API routes defined?",
  "What's the biggest security risk?",
];

const LOADING_STAGES = [
  "Fetching repository tree…",
  "Scanning for vulnerabilities…",
  "Building knowledge graph…",
  "Querying Prune…",
];

const SEVERITY_CONFIG: Record<
  Severity,
  { text: string; dot: string; borderLeft: string }
> = {
  critical: {
    text: "text-[#F87171]",
    dot: "bg-[#F87171]",
    borderLeft: "border-l-2 border-l-[#F87171]",
  },
  high: {
    text: "text-[#FB923C]",
    dot: "bg-[#FB923C]",
    borderLeft: "border-l-2 border-l-[#FB923C]",
  },
  medium: {
    text: "text-[#FACC15]",
    dot: "bg-[#FACC15]",
    borderLeft: "border-l-2 border-l-[#FACC15]",
  },
  low: {
    text: "text-[#A1A1AA]",
    dot: "bg-[#A1A1AA]",
    borderLeft: "border-l-2 border-l-[#A1A1AA]",
  },
  info: {
    text: "text-[#71717A]",
    dot: "bg-[#71717A]",
    borderLeft: "border-l-2 border-l-[#71717A]",
  },
};

type ActiveTab = "graph" | "security" | "wiki" | "chat";

export default function HomePage() {
  const [repoInput, setRepoInput] = useState("expressjs/express");
  const [loading, setLoading] = useState(false);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [loadingStageIdx, setLoadingStageIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("graph");

  const [severityFilter, setSeverityFilter] = useState<Severity | "all">("all");
  const [expandedFindings, setExpandedFindings] = useState<Set<string>>(
    () => new Set()
  );
  const [copiedFindingId, setCopiedFindingId] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => {
    if (!loading) {
      setLoadingStageIdx(0);
      return;
    }
    const interval = setInterval(() => {
      setLoadingStageIdx((prev) => (prev + 1) % LOADING_STAGES.length);
    }, 1500);
    return () => clearInterval(interval);
  }, [loading]);

  const severityCounts = useMemo(() => {
    const counts: Record<Severity, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    };
    if (!analysis) return counts;
    for (const f of analysis.findings) {
      counts[f.severity]++;
    }
    return counts;
  }, [analysis]);

  const filteredFindings = useMemo(() => {
    if (!analysis) return [];
    if (severityFilter === "all") return analysis.findings;
    return analysis.findings.filter((f) => f.severity === severityFilter);
  }, [analysis, severityFilter]);

  async function handleAnalyze(targetRepo?: string) {
    const query = (targetRepo ?? repoInput).trim();
    if (!query || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: query }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Analysis failed.");
      }
      setAnalysis(data);
      setSeverityFilter("all");
      setExpandedFindings(new Set());
      setChatMessages([
        {
          role: "assistant",
          content: `Analyzed \`${data.metadata.fullName}\` (${data.totalFilesScanned} files, ${data.findings.length} finding(s)). Ask about architecture, auth, API routes, or vulnerabilities.`,
        },
      ]);
      setActiveTab("graph");
      setLoading(false);

      // Phase 2: fetch Prune AI insights asynchronously without blocking graph/findings
      setInsightsLoading(true);
      fetch("/api/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metadata: data.metadata,
          files: data.analyzedFiles.map(
            (f: { path: string; language: string; lines: number }) => ({
              path: f.path,
              language: f.language,
              lines: f.lines,
            })
          ),
          findings: data.findings,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((insights) => {
          if (!insights) return;
          setAnalysis((prev) => {
            if (!prev || prev.metadata.fullName !== data.metadata.fullName) {
              return prev;
            }
            return {
              ...prev,
              architectureSummary: insights.architectureSummary,
              wikiMarkdown: insights.wikiMarkdown,
              pruneUsed: insights.pruneUsed,
              pruneModel: insights.pruneModel,
              graphExport: {
                ...prev.graphExport,
                summary: insights.architectureSummary,
                wiki: insights.wikiMarkdown,
              },
            };
          });
        })
        .catch(() => {
          // keep static fallback on failure
        })
        .finally(() => {
          setInsightsLoading(false);
        });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to analyze repository."
      );
      setLoading(false);
    }
  }

  async function sendChatQuestion(question: string) {
    if (!analysis || !question.trim() || chatLoading) return;

    const cleanQ = question.trim();
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", content: cleanQ }]);
    setChatLoading(true);

    try {
      const findingsText = analysis.findings
        .slice(0, 10)
        .map(
          (f) =>
            `- [${f.severity.toUpperCase()}] ${f.title} (${f.file}:${f.line})`
        )
        .join("\n");
      const filesText = analysis.analyzedFiles
        .map((f) => `- ${f.path} (${f.language}, ${f.lines} lines)`)
        .join("\n");

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: cleanQ,
          repoName: analysis.metadata.fullName,
          summary: analysis.architectureSummary,
          findingsText,
          filesText,
          files: analysis.analyzedFiles.map((f) => ({
            path: f.path,
            content: f.content,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Chat request failed.");
      }
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.answer },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Failed to answer."}`,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  function toggleFinding(id: string) {
    setExpandedFindings((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCopyFix(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFindingId(id);
      setTimeout(() => setCopiedFindingId(null), 1500);
    } catch {
      // ignore
    }
  }

  const scoreColor =
    analysis && analysis.securityScore >= 80
      ? "bg-[#A3E635]"
      : analysis && analysis.securityScore >= 55
      ? "bg-[#FACC15]"
      : "bg-[#F87171]";

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0A0B] text-[#FAFAFA]">
      {/* Slim Sticky Header (56px) */}
      <header className="sticky top-0 z-30 h-14 border-b border-white/8 bg-[#0A0A0B]/95 backdrop-blur-sm shadow-[0_1px_12px_rgba(0,0,0,0.45)]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-[6px] bg-[#A3E635] text-[#0A0A0B] flex items-center justify-center shrink-0">
              <ScanSearch className="w-4 h-4 stroke-[2.25]" />
            </div>
            <span className="font-semibold text-base tracking-tight text-[#FAFAFA]">
              RepoLens
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-[#71717A]">
              HackOdisha 6.0
            </span>
            {analysis && (
              <span
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/8 bg-[#111113] px-2.5 py-1 text-xs font-mono text-[#A1A1AA]"
                title={
                  analysis.pruneUsed
                    ? `Prune active (${analysis.pruneModel})`
                    : "Static mode — Prune key not configured on server"
                }
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    analysis.pruneUsed ? "bg-[#A3E635]" : "bg-[#71717A]"
                  }`}
                />
                {analysis.pruneUsed ? "PRUNE LIVE" : "STATIC MODE"}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* Compact Left-Aligned Hero + Command Bar */}
        <section className="max-w-3xl space-y-4">
          <p className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            REPOSITORY INTELLIGENCE
          </p>

          <h1
            className={`font-semibold tracking-tight text-[#FAFAFA] transition-all ${
              analysis
                ? "text-2xl sm:text-3xl"
                : "text-4xl sm:text-[44px] sm:leading-[1.1]"
            }`}
          >
            Understand any codebase. Find its risks.
          </h1>

          {!analysis && (
            <p className="text-sm sm:text-base text-[#A1A1AA] leading-relaxed">
              Map module dependencies, scan for CWE vulnerabilities, and query
              public GitHub repositories through the Prune AI gateway.
            </p>
          )}

          {/* Command Bar Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAnalyze();
            }}
            className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-[8px] border border-white/8 hover:border-white/14 focus-within:border-[#A3E635] focus-within:ring-1 focus-within:ring-[#A3E635] bg-[#111113] p-1.5 transition"
          >
            <div className="flex items-center gap-2.5 flex-1 px-2.5">
              <GitBranch className="w-4 h-4 text-[#71717A] shrink-0" />
              <input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="owner/repo or https://github.com/owner/repo"
                aria-label="GitHub repository"
                className="w-full bg-transparent py-2 text-sm font-mono text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !repoInput.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-[6px] bg-[#A3E635] hover:bg-[#bef264] active:bg-[#84cc16] disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-sm font-semibold text-[#0A0A0B] focus:outline-none focus:ring-2 focus:ring-[#A3E635] focus:ring-offset-2 focus:ring-offset-[#111113] transition cursor-pointer shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing
                </>
              ) : (
                "Analyze"
              )}
            </button>
          </form>

          {/* Example Repo Links */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#71717A]">
            <span>Try:</span>
            {EXAMPLE_REPOS.map((repo) => (
              <button
                key={repo}
                type="button"
                disabled={loading}
                onClick={() => {
                  setRepoInput(repo);
                  handleAnalyze(repo);
                }}
                className="text-[#A1A1AA] hover:text-[#A3E635] underline decoration-white/15 underline-offset-4 hover:decoration-[#A3E635] focus:outline-none focus:text-[#A3E635] disabled:opacity-50 transition cursor-pointer"
              >
                {repo}
              </button>
            ))}
          </div>

          {/* Thin Stats Strip */}
          {!analysis && !loading && (
            <div className="pt-2 border-t border-white/8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#71717A]">
              <span>40 files analyzed</span>
              <span className="text-white/15">·</span>
              <span>7 CWE rules</span>
              <span className="text-white/15">·</span>
              <span>Prune AI gateway</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-[8px] border border-[#F87171]/40 bg-[#111113] px-4 py-3 text-sm text-[#F87171] flex items-center gap-2.5"
            >
              <AlertOctagon className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Loading Skeleton + Cycling Stages */}
        {loading && (
          <section className="space-y-4 animate-fade-in">
            <div className="rounded-[8px] border border-white/8 bg-[#111113] px-4 py-3 flex items-center gap-3">
              <Loader2 className="w-4 h-4 animate-spin text-[#A3E635] shrink-0" />
              <span className="text-sm font-mono text-[#FAFAFA]">
                {LOADING_STAGES[loadingStageIdx]}
              </span>
            </div>

            <div className="rounded-[8px] border border-white/8 bg-[#111113] p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 w-20 rounded bg-white/[0.06]" />
                  <div className="h-5 w-28 rounded bg-white/[0.08]" />
                </div>
              ))}
            </div>

            <div className="rounded-[8px] border border-white/8 bg-[#111113] h-[420px] p-4 flex flex-col justify-between">
              <div className="h-8 w-64 rounded bg-white/[0.06]" />
              <div className="h-4 w-48 rounded bg-white/[0.05] mx-auto" />
              <div className="h-4 w-80 rounded bg-white/[0.05]" />
            </div>
          </section>
        )}

        {/* Results */}
        {analysis && !loading && (
          <section className="space-y-6 animate-fade-in">
            {/* Single Horizontal Summary Bar */}
            <div className="rounded-[8px] border border-white/8 bg-[#111113] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-white/8">
              <div className="col-span-2 sm:col-span-1 lg:col-span-2 p-3.5 flex flex-col justify-center min-w-0">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                  REPOSITORY
                </span>
                <a
                  href={analysis.metadata.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#FAFAFA] hover:text-[#A3E635] truncate transition"
                >
                  <span className="truncate">{analysis.metadata.fullName}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
                <span className="text-xs font-mono text-[#71717A] mt-0.5">
                  {analysis.metadata.language}
                </span>
              </div>

              <div className="p-3.5 flex flex-col justify-center">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                  STARS / FORKS
                </span>
                <span className="mt-1 text-sm font-mono text-[#FAFAFA] tabular-nums">
                  {analysis.metadata.stars.toLocaleString()} /{" "}
                  {analysis.metadata.forks.toLocaleString()}
                </span>
              </div>

              <div className="p-3.5 flex flex-col justify-center">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                  FILES ANALYZED
                </span>
                <span className="mt-1 text-sm font-mono text-[#FAFAFA] tabular-nums">
                  {analysis.totalFilesScanned}{" "}
                  <span className="text-[#71717A]">
                    / {analysis.totalTreeFiles}
                  </span>
                </span>
              </div>

              <div className="p-3.5 flex flex-col justify-center">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                  SECURITY SCORE
                </span>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-mono font-semibold text-[#FAFAFA] tabular-nums">
                    {analysis.securityScore}
                  </span>
                  <span className="text-xs font-mono text-[#71717A]">/100</span>
                </div>
                <div className="mt-1.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full ${scoreColor}`}
                    style={{ width: `${analysis.securityScore}%` }}
                  />
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 p-3.5 flex flex-col justify-center min-w-0">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                  PRUNE GATEWAY
                </span>
                <span className="mt-1 text-xs font-mono text-[#FAFAFA] truncate">
                  {insightsLoading
                    ? "Generating AI summary…"
                    : analysis.pruneUsed
                    ? analysis.pruneModel
                    : "Static mode — Prune key not configured on server"}
                </span>
              </div>
            </div>

            {/* Sticky Underline Tabs */}
            <div className="sticky top-14 z-20 bg-[#0A0A0B]/95 backdrop-blur-sm border-b border-white/8 -mx-4 px-4 sm:mx-0 sm:px-0">
              <nav
                aria-label="Analysis views"
                className="flex items-center gap-6 overflow-x-auto no-scrollbar"
              >
                {(
                  [
                    { id: "graph", label: "GRAPH" },
                    {
                      id: "security",
                      label: `FINDINGS (${analysis.findings.length})`,
                    },
                    { id: "wiki", label: "WIKI" },
                    { id: "chat", label: "CHAT" },
                  ] as const
                ).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`py-3 text-xs font-mono tracking-wider whitespace-nowrap border-b-2 focus:outline-none transition cursor-pointer ${
                        isActive
                          ? "border-[#A3E635] text-[#FAFAFA] font-semibold"
                          : "border-transparent text-[#71717A] hover:text-[#A1A1AA]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Tab Panels */}
            {activeTab === "graph" && (
              <KnowledgeGraph
                nodes={analysis.nodes}
                edges={analysis.edges}
                graphExport={analysis.graphExport}
              />
            )}

            {activeTab === "security" && (
              <div className="space-y-4">
                {analysis.findings.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSeverityFilter("all")}
                      className={`rounded-[6px] px-2.5 py-1 text-xs font-mono border transition cursor-pointer ${
                        severityFilter === "all"
                          ? "border-[#A3E635] text-[#FAFAFA] bg-white/[0.06]"
                          : "border-white/8 text-[#71717A] hover:text-[#A1A1AA]"
                      }`}
                    >
                      ALL ({analysis.findings.length})
                    </button>
                    {(["critical", "high", "medium", "low"] as Severity[]).map(
                      (sev) =>
                        severityCounts[sev] > 0 && (
                          <button
                            key={sev}
                            type="button"
                            onClick={() => setSeverityFilter(sev)}
                            className={`rounded-[6px] px-2.5 py-1 text-xs font-mono uppercase border transition cursor-pointer ${
                              severityFilter === sev
                                ? `border-[#A3E635] bg-white/[0.06] ${SEVERITY_CONFIG[sev].text}`
                                : "border-white/8 text-[#71717A] hover:text-[#A1A1AA]"
                            }`}
                          >
                            {sev} ({severityCounts[sev]})
                          </button>
                        )
                    )}
                  </div>
                )}

                {filteredFindings.length === 0 ? (
                  <div className="rounded-[8px] border border-white/8 bg-[#111113] p-8 flex items-center justify-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-[#A3E635] shrink-0" />
                    <span className="text-sm font-mono text-[#FAFAFA]">
                      No findings in analyzed files
                    </span>
                  </div>
                ) : (
                  <div className="rounded-[8px] border border-white/8 bg-[#111113] divide-y divide-white/8 overflow-hidden">
                    {filteredFindings.map((finding) => {
                      const sev = SEVERITY_CONFIG[finding.severity];
                      const isExpanded = expandedFindings.has(finding.id);

                      return (
                        <div
                          key={finding.id}
                          className={`${sev.borderLeft} p-4 space-y-2.5 hover:bg-white/[0.02] transition`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-3 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1.5 text-xs font-mono uppercase ${sev.text} shrink-0`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${sev.dot}`}
                                />
                                {finding.severity}
                              </span>
                              {finding.cwe && (
                                <span className="text-xs font-mono text-[#71717A] shrink-0">
                                  {finding.cwe}
                                </span>
                              )}
                              <span className="text-sm font-medium text-[#FAFAFA]">
                                {finding.title}
                              </span>
                            </div>

                            <span className="text-xs font-mono text-[#A1A1AA] truncate max-w-full">
                              {finding.file}:{finding.line}
                            </span>
                          </div>

                          <pre className="rounded-[6px] bg-[#0A0A0B] border border-white/8 px-3 py-2 text-xs font-mono text-[#A1A1AA] overflow-x-auto">
                            {finding.snippet}
                          </pre>

                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleFinding(finding.id)}
                              className="inline-flex items-center gap-1.5 text-xs font-mono text-[#A1A1AA] hover:text-[#FAFAFA] focus:outline-none focus:text-[#A3E635] transition cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#A3E635]" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              {isExpanded ? "Hide details & fix" : "Show details & fix"}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                handleCopyFix(finding.id, finding.remediation)
                              }
                              className="inline-flex items-center gap-1 text-xs font-mono text-[#71717A] hover:text-[#FAFAFA] transition cursor-pointer"
                            >
                              {copiedFindingId === finding.id ? (
                                <Check className="w-3.5 h-3.5 text-[#A3E635]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedFindingId === finding.id ? "Copied" : "Copy fix"}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="pt-2 border-t border-white/8 grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                              <div>
                                <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A] mb-1">
                                  EXPLANATION
                                </div>
                                <p className="text-[#A1A1AA] leading-relaxed">
                                  {finding.explanation}
                                </p>
                              </div>
                              <div>
                                <div className="text-[11px] font-mono uppercase tracking-widest text-[#A3E635] mb-1">
                                  REMEDIATION
                                </div>
                                <p className="text-[#FAFAFA] leading-relaxed">
                                  {finding.remediation}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === "wiki" && (
              <div className="rounded-[8px] border border-white/8 bg-[#111113] p-5 sm:p-8">
                <div className="max-w-3xl space-y-4">
                  {insightsLoading && (
                    <div className="rounded-[6px] border border-white/8 bg-[#0A0A0B] px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-mono text-[#A1A1AA]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A3E635] shrink-0" />
                      <span>Generating AI summary via Prune…</span>
                    </div>
                  )}
                  <MarkdownView content={analysis.wikiMarkdown} />
                </div>
              </div>
            )}

            {activeTab === "chat" && (
              <div className="rounded-[8px] border border-white/8 bg-[#111113] flex flex-col h-[540px] overflow-hidden">
                {/* Suggested Questions */}
                <div className="px-4 py-2.5 border-b border-white/8 flex flex-wrap items-center gap-2 bg-[#0A0A0B]/60">
                  <span className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                    PROMPTS:
                  </span>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={chatLoading}
                      onClick={() => sendChatQuestion(q)}
                      className="rounded-[6px] border border-white/8 hover:border-white/14 bg-[#111113] hover:bg-white/[0.04] px-2.5 py-1 text-xs font-mono text-[#A1A1AA] hover:text-[#FAFAFA] disabled:opacity-50 transition cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {chatMessages.map((msg, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
                        {msg.role === "user" ? (
                          <span className="text-[#A3E635]">YOU</span>
                        ) : (
                          <span>REPOLENS</span>
                        )}
                      </div>
                      <div className="pl-3 border-l border-white/10 text-sm text-[#FAFAFA]">
                        {msg.role === "user" ? (
                          <p className="text-sm text-[#FAFAFA]">{msg.content}</p>
                        ) : (
                          <MarkdownView content={msg.content} />
                        )}
                      </div>
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="flex items-center gap-2 text-xs font-mono text-[#A1A1AA]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A3E635]" />
                      Querying Prune AI…
                    </div>
                  )}
                </div>

                {/* Fixed Bottom Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendChatQuestion(chatInput);
                  }}
                  className="p-3 border-t border-white/8 bg-[#0A0A0B] flex gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask about auth, API routes, or security risks..."
                    className="flex-1 rounded-[6px] border border-white/8 bg-[#111113] px-3 py-2 text-sm font-mono text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#A3E635] focus:border-[#A3E635]"
                  />
                  <button
                    type="submit"
                    disabled={chatLoading || !chatInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#A3E635] hover:bg-[#bef264] active:bg-[#84cc16] disabled:opacity-50 px-4 py-2 text-sm font-semibold text-[#0A0A0B] focus:outline-none focus:ring-2 focus:ring-[#A3E635] transition cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="border-t border-white/8 py-4 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto text-xs font-mono text-[#71717A]">
          RepoLens · Built for HackOdisha 6.0 · Public repositories only
        </div>
      </footer>
    </div>
  );
}
