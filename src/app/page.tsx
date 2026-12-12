"use client";

import React, { useMemo, useState } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  GitFork,
  Star,
  Cpu,
  MessageSquare,
  FileText,
  Network,
  KeyRound,
  Send,
  Loader2,
  ExternalLink,
  AlertOctagon,
  Sparkles,
  Copy,
  Check,
  Lock,
} from "lucide-react";
import KnowledgeGraph from "@/components/KnowledgeGraph";
import MarkdownView from "@/components/MarkdownView";
import { ChatMessage, RepoAnalysis, Severity } from "@/lib/types";

const EXAMPLE_REPOS = [
  "expressjs/express",
  "pallets/flask",
  "fastapi/fastapi",
  "vercel/next.js",
];

const QUICK_PROMPTS = [
  "What are the biggest security risks in this repo?",
  "Explain the architecture and main entrypoints.",
  "How do the core modules depend on each other?",
  "How should we fix the highest-severity finding?",
];

const SEVERITY_STYLES: Record<Severity, string> = {
  critical: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  high: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  medium: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  low: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  info: "bg-slate-500/15 text-slate-300 border-slate-500/40",
};

type ActiveTab = "graph" | "security" | "wiki" | "chat";

function SecurityGauge({ score }: { score: number }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const stroke =
    score >= 80 ? "#34d399" : score >= 55 ? "#fbbf24" : "#fb7185";

  return (
    <div className="relative h-16 w-16 shrink-0 flex items-center justify-center">
      <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="#1e293b"
          strokeWidth="6"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700"
        />
      </svg>
      <span className="absolute text-sm font-bold text-white tabular-nums">
        {score}
      </span>
    </div>
  );
}

export default function HomePage() {
  const [repoInput, setRepoInput] = useState("expressjs/express");
  const [pruneKey, setPruneKey] = useState("");
  const [pruneModel, setPruneModel] = useState("");
  const [showSettings, setShowSettings] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("graph");

  const [severityFilter, setSeverityFilter] = useState<Severity | "all">("all");
  const [copiedFindingId, setCopiedFindingId] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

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
    if (!query) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoUrl: query,
          pruneApiKey: pruneKey || undefined,
          pruneModel: pruneModel || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Analysis failed.");
      }
      setAnalysis(data);
      setSeverityFilter("all");
      setChatMessages([
        {
          role: "assistant",
          content: `Analyzed **${data.metadata.fullName}** (${data.totalFilesScanned} prioritized files, ${data.findings.length} security finding(s)). Ask me anything about its architecture, dependencies, or vulnerabilities.`,
        },
      ]);
      setActiveTab("graph");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to analyze repository.");
    } finally {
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
          pruneApiKey: pruneKey || undefined,
          pruneModel: pruneModel || undefined,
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

  async function handleCopyFix(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFindingId(id);
      setTimeout(() => setCopiedFindingId(null), 1500);
    } catch {
      // ignore
    }
  }

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 relative overflow-x-hidden">
      {/* Ambient Background Glows */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-indigo-600/15 blur-3xl" />
        <div className="absolute top-1/3 -right-32 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl" />
      </div>

      {/* Header */}
      <header className="border-b border-slate-800/80 bg-[#060913]/85 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500/30 to-sky-500/20 border border-indigo-400/40 flex items-center justify-center shadow-inner">
              <ShieldCheck className="w-5 h-5 text-indigo-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base tracking-tight text-white">
                  RepoLens
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  Graphify · Prune · ArgosX
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Repository Knowledge Graph &amp; AI Security Auditor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
              <Lock className="w-3 h-3" />
              ArgosX Hardened
            </span>
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/90 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
              {pruneKey ? "Prune Key Override Active" : "Prune Settings"}
            </button>
          </div>
        </div>

        {showSettings && (
          <div className="border-t border-slate-800 bg-slate-900/80 backdrop-blur">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-2 flex-1 min-w-[240px]">
                <span className="text-slate-300 shrink-0">Prune Key Override:</span>
                <input
                  type="password"
                  value={pruneKey}
                  onChange={(e) => setPruneKey(e.target.value)}
                  placeholder="Optional (uses .env.local PRUNE_API_KEY by default)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-slate-300">Model Override:</span>
                <input
                  type="text"
                  value={pruneModel}
                  onChange={(e) => setPruneModel(e.target.value)}
                  placeholder="From .env.local (e.g. gemini-2.5-flash)"
                  className="w-60 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </label>
            </div>
          </div>
        )}
      </header>

      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Hero / Search */}
        <section className="rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900/90 via-slate-950/95 to-indigo-950/40 p-6 sm:p-8 shadow-2xl shadow-black/40">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-medium text-indigo-300 mb-3">
            <Sparkles className="w-3.5 h-3.5" />
            HackOdisha 6.0 · Instant Codebase Intelligence
          </div>
          <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
            Turn any GitHub repo into a Knowledge Graph &amp; Security Audit
          </h1>
          <p className="text-sm sm:text-base text-slate-300 mt-2 max-w-2xl leading-relaxed">
            Map module dependencies in Graphify format, detect high-risk
            vulnerabilities (secrets, XSS, SQLi, command injection), and chat
            with your codebase via Prune.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAnalyze();
            }}
            className="mt-6 flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="owner/repo or https://github.com/owner/repo"
                className="w-full rounded-xl border border-slate-700/90 bg-slate-950/90 pl-10 pr-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 disabled:opacity-60 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Scanning Repo…
                </>
              ) : (
                "Analyze Repository"
              )}
            </button>
          </form>

          <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>Quick try:</span>
            {EXAMPLE_REPOS.map((repo) => (
              <button
                key={repo}
                type="button"
                onClick={() => {
                  setRepoInput(repo);
                  handleAnalyze(repo);
                }}
                className="rounded-lg border border-slate-800 bg-slate-900/80 hover:bg-slate-800 hover:border-slate-700 px-2.5 py-1 text-slate-300 transition font-mono text-[11px]"
              >
                {repo}
              </button>
            ))}
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Empty-state 3-pillar showcase */}
        {!analysis && !loading && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5">
              <Network className="w-6 h-6 text-indigo-400 mb-3" />
              <h3 className="text-sm font-semibold text-white">
                Graphify Knowledge Graph
              </h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Visualizes entrypoints, API routes, configs, and import edges,
                with one-click <code className="text-indigo-300">graphify/v1</code> JSON export.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5">
              <ShieldAlert className="w-6 h-6 text-rose-400 mb-3" />
              <h3 className="text-sm font-semibold text-white">
                CWE Static Security Audit
              </h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Flags hardcoded secrets, XSS sinks, SQL interpolation, shell
                injection, and wildcard CORS with actionable fixes.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5">
              <Cpu className="w-6 h-6 text-sky-400 mb-3" />
              <h3 className="text-sm font-semibold text-white">
                Prune Unified AI Q&amp;A
              </h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Generates architecture wikis and answers deep codebase questions
                through <code className="text-sky-300">api.withprune.com/v1</code>.
              </p>
            </div>
          </section>
        )}

        {/* Results */}
        {analysis && (
          <section className="space-y-6">
            {/* Repo Header + KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <a
                      href={analysis.metadata.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-lg font-bold text-white hover:text-indigo-300 transition"
                    >
                      {analysis.metadata.fullName}
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <p className="text-xs text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                      {analysis.metadata.description}
                    </p>
                  </div>
                  <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 shrink-0">
                    {analysis.metadata.language}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-400" />
                    {analysis.metadata.stars.toLocaleString()}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <GitFork className="w-3.5 h-3.5 text-slate-400" />
                    {analysis.metadata.forks.toLocaleString()}
                  </span>
                  <span>
                    {analysis.totalFilesScanned} / {analysis.totalTreeFiles} files
                    scanned
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-400">Security Score</div>
                  <div className="text-sm font-semibold text-white mt-1">
                    {analysis.securityScore >= 80
                      ? "Strong Posture"
                      : analysis.securityScore >= 55
                      ? "Needs Review"
                      : "High Risk"}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {analysis.findings.length} finding(s)
                  </div>
                </div>
                <SecurityGauge score={analysis.securityScore} />
              </div>

              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 flex flex-col justify-between">
                <div className="text-xs text-slate-400 flex items-center justify-between">
                  <span>AI Gateway (Prune)</span>
                  <Cpu className="w-4 h-4 text-indigo-400" />
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      analysis.pruneUsed ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  <span className="text-base font-semibold text-white">
                    {analysis.pruneUsed ? "Live Prune AI" : "Static Mode"}
                  </span>
                </div>
                <div className="text-xs text-slate-400 mt-1 truncate font-mono">
                  {analysis.pruneUsed
                    ? analysis.pruneModel
                    : "Set PRUNE_API_KEY in .env.local"}
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => setActiveTab("graph")}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  activeTab === "graph"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                    : "bg-slate-900/80 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Network className="w-3.5 h-3.5" />
                Knowledge Graph ({analysis.nodes.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("security")}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  activeTab === "security"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                    : "bg-slate-900/80 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Security Findings ({analysis.findings.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("wiki")}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  activeTab === "wiki"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                    : "bg-slate-900/80 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Architecture &amp; Wiki
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("chat")}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  activeTab === "chat"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                    : "bg-slate-900/80 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Ask Prune AI
              </button>
            </div>

            {/* Tab Panels */}
            {activeTab === "graph" && (
              <KnowledgeGraph
                nodes={analysis.nodes}
                edges={analysis.edges}
                graphifyExport={analysis.graphifyExport}
              />
            )}

            {activeTab === "security" && (
              <div className="space-y-4">
                {analysis.findings.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSeverityFilter("all")}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition ${
                        severityFilter === "all"
                          ? "bg-slate-800 text-white border-slate-600"
                          : "bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200"
                      }`}
                    >
                      All ({analysis.findings.length})
                    </button>
                    {(["critical", "high", "medium", "low"] as Severity[]).map(
                      (sev) =>
                        severityCounts[sev] > 0 && (
                          <button
                            key={sev}
                            type="button"
                            onClick={() => setSeverityFilter(sev)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium border capitalize transition ${
                              severityFilter === sev
                                ? SEVERITY_STYLES[sev]
                                : "bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200"
                            }`}
                          >
                            {sev} ({severityCounts[sev]})
                          </button>
                        )
                    )}
                  </div>
                )}

                {filteredFindings.length === 0 ? (
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-8 text-center">
                    <ShieldCheck className="w-9 h-9 text-emerald-400 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-emerald-200">
                      No vulnerabilities in this view
                    </div>
                    <p className="text-xs text-emerald-300/80 mt-1">
                      Scanned {analysis.totalFilesScanned} prioritized files for
                      secrets, injection sinks, XSS, and misconfigurations.
                    </p>
                  </div>
                ) : (
                  filteredFindings.map((finding) => (
                    <div
                      key={finding.id}
                      className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${
                              SEVERITY_STYLES[finding.severity]
                            }`}
                          >
                            {finding.severity}
                          </span>
                          <h3 className="text-sm font-semibold text-white">
                            {finding.title}
                          </h3>
                        </div>
                        <span className="text-xs text-slate-400 font-mono">
                          {finding.file}:{finding.line}
                          {finding.cwe ? ` · ${finding.cwe}` : ""}
                        </span>
                      </div>

                      <pre className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs text-amber-200 overflow-x-auto font-mono">
                        {finding.snippet}
                      </pre>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="rounded-xl bg-slate-950/60 border border-slate-800/80 p-3">
                          <div className="font-semibold text-slate-300">
                            Why it matters
                          </div>
                          <p className="text-slate-400 mt-1 leading-relaxed">
                            {finding.explanation}
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-950/20 border border-emerald-500/20 p-3 flex flex-col justify-between gap-2">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-emerald-300">
                                Recommended Fix
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyFix(finding.id, finding.remediation)
                                }
                                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
                              >
                                {copiedFindingId === finding.id ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                {copiedFindingId === finding.id ? "Copied" : "Copy"}
                              </button>
                            </div>
                            <p className="text-slate-300 mt-1 leading-relaxed">
                              {finding.remediation}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === "wiki" && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6">
                  <MarkdownView content={analysis.wikiMarkdown} />
                </div>
                <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-4">
                  <h3 className="text-sm font-semibold text-white mb-3">
                    Scanned Files ({analysis.analyzedFiles.length})
                  </h3>
                  <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
                    {analysis.analyzedFiles.map((f) => (
                      <div
                        key={f.path}
                        className="flex items-center justify-between gap-2 text-xs rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-2"
                      >
                        <span className="truncate text-slate-200 font-mono text-[11px]">
                          {f.path}
                        </span>
                        <span className="text-slate-400 shrink-0 tabular-nums">
                          {f.lines}L
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === "chat" && (
              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-4 sm:p-5 flex flex-col h-[520px]">
                <div className="flex flex-wrap gap-1.5 mb-3 pb-3 border-b border-slate-800">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={chatLoading}
                      onClick={() => sendChatQuestion(q)}
                      className="rounded-lg border border-slate-700/80 bg-slate-950/80 hover:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 transition"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                  {chatMessages.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`flex ${
                        msg.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                          msg.role === "user"
                            ? "bg-indigo-600 text-white text-xs sm:text-sm"
                            : "bg-slate-950 border border-slate-800 text-slate-200"
                        }`}
                      >
                        {msg.role === "user" ? (
                          msg.content
                        ) : (
                          <MarkdownView content={msg.content} />
                        )}
                      </div>
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="flex items-center gap-2 text-xs text-slate-400 px-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                      Querying Prune AI…
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendChatQuestion(chatInput);
                  }}
                  className="mt-3 pt-3 border-t border-slate-800 flex gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask about security risks, entrypoints, or module dependencies…"
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={chatLoading || !chatInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white transition"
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
    </div>
  );
}
