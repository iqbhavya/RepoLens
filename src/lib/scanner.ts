import {
  AnalyzedFile,
  GraphEdge,
  GraphNode,
  NodeKind,
  RepoMetadata,
  SecurityFinding,
  Severity,
} from "./types";

interface ScanRule {
  id: string;
  title: string;
  severity: Severity;
  category: string;
  cwe: string;
  pattern: RegExp;
  explanation: string;
  remediation: string;
  skipMarkdown?: boolean;
  requiresSecurityContext?: boolean;
  allowInStrings?: boolean;
}

const SCAN_RULES: ScanRule[] = [
  {
    id: "hardcoded-secret",
    title: "Potential Hardcoded API Key or Secret",
    severity: "critical",
    category: "Secrets Exposure",
    cwe: "CWE-798",
    pattern:
      /(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----)/,
    explanation:
      "A credential or private key literal appears directly in source code. Anyone with repo read access can extract and abuse it.",
    remediation:
      "Revoke the exposed credential immediately, move it to environment variables (.env), and add secret scanning in CI.",
    skipMarkdown: true,
    allowInStrings: true,
  },
  {
    id: "code-eval",
    title: "Dynamic Code Execution (eval / new Function)",
    severity: "high",
    category: "Code Injection",
    cwe: "CWE-95",
    pattern: /(?:^|[^.\w$])(?:eval\s*\(|new\s+Function\s*\()/,
    explanation:
      "Executing strings as code allows arbitrary code execution if any user-controlled input reaches this call.",
    remediation:
      "Replace eval/Function with safe JSON parsing, explicit dispatch tables, or a sandboxed expression parser.",
    skipMarkdown: true,
  },
  {
    id: "command-injection",
    title: "Shell Command Execution Sink",
    severity: "high",
    category: "Command Injection",
    cwe: "CWE-78",
    pattern:
      /(?:\bexecSync\s*\(|\bchild_process\.exec\s*\(|(?:^|[^.\w$])exec\s*\([^)]*(?:\$\{|\+)|subprocess\.(?:run|Popen)\s*\([^)]*shell\s*=\s*True|\bos\.system\s*\()/,
    explanation:
      "Invoking a system shell with interpolated arguments can allow attackers to chain arbitrary OS commands.",
    remediation:
      "Use execFile / spawn with an explicit argument array and shell: false, and validate all inputs against an allowlist.",
    skipMarkdown: true,
  },
  {
    id: "xss-sink",
    title: "Unsanitized HTML / DOM Injection Sink",
    severity: "medium",
    category: "Cross-Site Scripting (XSS)",
    cwe: "CWE-79",
    pattern:
      /(?:\bdangerouslySetInnerHTML\s*=\s*\{|\.\s*innerHTML\s*=|\bdocument\.write\s*\()/,
    explanation:
      "Writing raw HTML directly into the DOM can execute injected scripts if untrusted data is rendered.",
    remediation:
      "Render plain text via JSX/textContent or sanitize HTML with DOMPurify before rendering.",
    skipMarkdown: true,
  },
  {
    id: "sql-interpolation",
    title: "String-Interpolated SQL Query",
    severity: "high",
    category: "SQL Injection",
    cwe: "CWE-89",
    pattern:
      /(SELECT|INSERT|UPDATE|DELETE)\s+[^;\n]*(\$\{[^}]+\}|%s|\+\s*[a-zA-Z_])/i,
    explanation:
      "Building SQL queries via string concatenation or template literals risks SQL injection.",
    remediation:
      "Use parameterized queries / prepared statements or an ORM query builder with bound parameters.",
    skipMarkdown: true,
    allowInStrings: true,
  },
  {
    id: "wildcard-cors",
    title: "Permissive Wildcard CORS Policy",
    severity: "medium",
    category: "Security Misconfiguration",
    cwe: "CWE-942",
    pattern: /Access-Control-Allow-Origin['":\s]+\*|origin:\s*['"]\*['"]/,
    explanation:
      "Allowing all origins (*) can expose sensitive API responses to untrusted third-party websites.",
    remediation:
      "Restrict CORS origins to an explicit allowlist of trusted frontend domains.",
    skipMarkdown: true,
    allowInStrings: true,
  },
  {
    id: "weak-random",
    title: "Non-Cryptographic Randomness (Math.random)",
    severity: "low",
    category: "Weak Cryptography",
    cwe: "CWE-338",
    pattern: /\bMath\.random\s*\(\)/,
    explanation:
      "Math.random() is predictable and should not be used for tokens, session IDs, or security-sensitive identifiers.",
    remediation:
      "Use crypto.randomUUID() or crypto.getRandomValues() for security-relevant identifiers.",
    skipMarkdown: true,
    requiresSecurityContext: true,
  },
];

const SEVERITY_PENALTY: Record<Severity, number> = {
  critical: 24,
  high: 14,
  medium: 7,
  low: 3,
  info: 0,
};

const TEST_PATH_REGEX = /(?:^|\/)(?:__tests__|tests?|specs?|fixtures?|mocks?)(?:\/|$)|\.(?:test|spec)\.[a-z]+$/i;
const PLACEHOLDER_SECRET_REGEX = /(?:your_|example|placeholder|dummy|sample|test_key|xxxx)/i;
const SECURITY_CONTEXT_REGEX = /\b(?:token|password|passwd|otp|session|secret|auth|api[_-]?key|nonce|csrf|salt|uuid|generate[_-]?id|random[_-]?id|session[_-]?id)\b/i;
const NON_SECURITY_RANDOM_REGEX = /\b(?:layout|animation|animate|shuffle|jitter|color|particle|offset|delay|angle|radius)\b/i;

function isCommentLine(trimmed: string): boolean {
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("<!--")
  );
}

function isPatternOrRuleDefinitionLine(trimmed: string): boolean {
  if (/^\s*pattern\s*:/.test(trimmed)) return true;
  // Detect JS/TS regex literals like /.../ or /.../gi on the line
  if (/(?:^|[=:(,\s!])\/(?:\\.|[^/\\\n])+\/[gimsuy]*/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Strip quoted string literals when checking for code-execution/DOM sink calls
 * so mentions inside error messages or docs strings are not flagged.
 */
function stripQuotedLiterals(line: string): string {
  return line
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/`(?:\\.|[^`\\])*`/g, "``");
}

function hasSecurityRandomContext(
  filePath: string,
  lines: string[],
  lineIdx: number
): boolean {
  const start = Math.max(0, lineIdx - 4);
  const end = Math.min(lines.length - 1, lineIdx + 4);
  const windowText = `${filePath}\n${lines.slice(start, end + 1).join("\n")}`;
  if (NON_SECURITY_RANDOM_REGEX.test(lines[lineIdx]) && !SECURITY_CONTEXT_REGEX.test(lines[lineIdx])) {
    return false;
  }
  return SECURITY_CONTEXT_REGEX.test(windowText);
}

function classifyNode(path: string): NodeKind {
  const lower = path.toLowerCase();
  if (lower.includes("/api/") || lower.startsWith("api/") || lower.includes("route.")) {
    return "api";
  }
  if (
    lower === "package.json" ||
    lower === "requirements.txt" ||
    lower.includes("config") ||
    lower.endsWith(".yml") ||
    lower.endsWith(".yaml") ||
    lower.endsWith(".json")
  ) {
    return "config";
  }
  if (
    lower.includes("index.") ||
    lower.includes("main.") ||
    lower.includes("app.") ||
    lower.includes("server.")
  ) {
    return "entry";
  }
  if (lower.endsWith(".tsx") || lower.endsWith(".jsx") || lower.includes("component")) {
    return "ui";
  }
  return "lib";
}

function extractImports(content: string): string[] {
  const imports = new Set<string>();
  const jsImport = /(?:import\s+.*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
  const pyImport = /^(?:from\s+([a-zA-Z0-9_.]+)\s+import|import\s+([a-zA-Z0-9_.]+))/gm;

  let match: RegExpExecArray | null;
  while ((match = jsImport.exec(content)) !== null) {
    imports.add(match[1]);
  }
  while ((match = pyImport.exec(content)) !== null) {
    imports.add(match[1] || match[2]);
  }
  return Array.from(imports);
}

export function runStaticScanAndGraph(
  metadata: RepoMetadata,
  files: AnalyzedFile[]
): {
  findings: SecurityFinding[];
  securityScore: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
} {
  const findings: SecurityFinding[] = [];
  const riskCountByFile = new Map<string, number>();

  for (const file of files) {
    const lowerPath = file.path.toLowerCase();
    const isMarkdown = lowerPath.endsWith(".md");
    const isEnvExample = lowerPath.endsWith(".env.example");
    const isTestFile = TEST_PATH_REGEX.test(file.path);
    const lines = file.content.split(/\r?\n/);

    lines.forEach((lineText, idx) => {
      const trimmed = lineText.trim();
      if (!trimmed || isCommentLine(trimmed) || isPatternOrRuleDefinitionLine(trimmed)) {
        return;
      }

      const codeOnlyLine = stripQuotedLiterals(lineText);

      for (const rule of SCAN_RULES) {
        if (rule.skipMarkdown && isMarkdown) continue;
        if (rule.id === "hardcoded-secret" && (isEnvExample || PLACEHOLDER_SECRET_REGEX.test(lineText))) {
          continue;
        }

        const targetLine = rule.allowInStrings ? lineText : codeOnlyLine;
        if (!rule.pattern.test(targetLine)) continue;

        if (rule.requiresSecurityContext && !hasSecurityRandomContext(file.path, lines, idx)) {
          continue;
        }

        const severity: Severity = isTestFile ? "low" : rule.severity;
        const category = isTestFile
          ? `${rule.category} (test-context)`
          : rule.category;
        const title = isTestFile ? `${rule.title} [test-context]` : rule.title;

        const findingId = `${rule.id}:${file.path}:${idx + 1}`;
        findings.push({
          id: findingId,
          title,
          severity,
          category,
          file: file.path,
          line: idx + 1,
          snippet: trimmed.slice(0, 140),
          explanation: rule.explanation,
          remediation: rule.remediation,
          cwe: rule.cwe,
        });
        riskCountByFile.set(file.path, (riskCountByFile.get(file.path) ?? 0) + 1);
      }
    });
  }

  // Sort findings by severity
  const order: Record<Severity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);

  const totalPenalty = findings.reduce(
    (sum, f) => sum + SEVERITY_PENALTY[f.severity],
    0
  );
  const securityScore = Math.max(12, Math.min(100, 100 - totalPenalty));

  // Build Knowledge Graph
  const repoNodeId = `repo:${metadata.fullName}`;
  const nodes: GraphNode[] = [
    {
      id: repoNodeId,
      label: metadata.repo,
      path: metadata.fullName,
      kind: "repo",
      language: metadata.language,
      riskCount: findings.length,
      summary: metadata.description,
    },
  ];
  const edges: GraphEdge[] = [];

  for (const file of files) {
    const riskCount = riskCountByFile.get(file.path) ?? 0;
    const baseKind = classifyNode(file.path);
    const kind: NodeKind = riskCount > 0 ? "hotspot" : baseKind;
    const shortLabel = file.path.split("/").pop() || file.path;

    nodes.push({
      id: file.path,
      label: shortLabel,
      path: file.path,
      kind,
      language: file.language,
      lines: file.content.split(/\r?\n/).length,
      riskCount,
    });

    edges.push({
      source: repoNodeId,
      target: file.path,
      relation: baseKind === "api" ? "exposes" : "contains",
    });
  }

  // Link relative/matching imports between analyzed files
  const filePaths = files.map((f) => f.path);
  for (const file of files) {
    const rawImports = extractImports(file.content);
    for (const imp of rawImports) {
      const normalized = imp.replace(/^\.\//, "").replace(/^\.\.\//, "").replace(/^@\//, "");
      if (!normalized || normalized.length < 2) continue;
      const target = filePaths.find(
        (p) =>
          p !== file.path &&
          (p.includes(normalized) ||
            p.replace(/\.(ts|tsx|js|jsx|py)$/, "").endsWith(normalized))
      );
      if (target) {
        edges.push({
          source: file.path,
          target,
          relation: "imports",
        });
      }
    }
  }

  return {
    findings: findings.slice(0, 30),
    securityScore,
    nodes,
    edges,
  };
}
