export type NodeKind =
  | "repo"
  | "entry"
  | "api"
  | "ui"
  | "lib"
  | "config"
  | "hotspot";

export interface GraphNode {
  id: string;
  label: string;
  path: string;
  kind: NodeKind;
  language?: string;
  lines?: number;
  riskCount: number;
  summary?: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  relation: "imports" | "contains" | "exposes" | "calls";
}

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export interface SecurityFinding {
  id: string;
  title: string;
  severity: Severity;
  category: string;
  file: string;
  line: number;
  snippet: string;
  explanation: string;
  remediation: string;
  cwe?: string;
}

export interface RepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  description: string;
  stars: number;
  forks: number;
  language: string;
  defaultBranch: string;
  htmlUrl: string;
  topics: string[];
  license?: string;
}

export interface AnalyzedFile {
  path: string;
  size: number;
  content: string;
  language: string;
}

export interface RepoGraphExport {
  schema: "repolens-graph/v1";
  generatedAt: string;
  repository: string;
  summary: string;
  nodes: Array<{
    id: string;
    type: NodeKind;
    path: string;
    riskCount: number;
  }>;
  edges: GraphEdge[];
  wiki: string;
}

export interface RepoAnalysis {
  metadata: RepoMetadata;
  securityScore: number;
  totalFilesScanned: number;
  totalTreeFiles: number;
  findings: SecurityFinding[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  architectureSummary: string;
  wikiMarkdown: string;
  pruneUsed: boolean;
  pruneModel?: string;
  analyzedFiles: Array<{
    path: string;
    language: string;
    lines: number;
    content: string;
  }>;
  graphExport: RepoGraphExport;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
