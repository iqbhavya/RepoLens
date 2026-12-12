import { AnalyzedFile, RepoMetadata } from "./types";

const OWNER_REPO_REGEX = /^[a-zA-Z0-9_.-]{1,100}$/;

const MAX_FILES = 40;
const MAX_FILE_CHARS = 12_000;
const MAX_TOTAL_CHARS = 300_000;
const RAW_FETCH_TIMEOUT_MS = 5_000;
const RAW_FETCH_CONCURRENCY = 10;

/**
 * Strictly parse a GitHub repository input (URL or "owner/repo") to prevent SSRF.
 */
export function parseGitHubRepoInput(input: string): { owner: string; repo: string } {
  const trimmed = input.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Please enter a GitHub repository URL or owner/repo.");
  }

  let owner = "";
  let repo = "";

  if (trimmed.includes("github.com")) {
    let url: URL;
    try {
      url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    } catch {
      throw new Error("Invalid GitHub URL format.");
    }
    if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
      throw new Error("Only github.com repositories are supported.");
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) {
      throw new Error("GitHub URL must include both owner and repository name.");
    }
    owner = parts[0];
    repo = parts[1];
  } else {
    const parts = trimmed.split("/").filter(Boolean);
    if (parts.length !== 2) {
      throw new Error('Use "owner/repo" or a full https://github.com/owner/repo URL.');
    }
    owner = parts[0];
    repo = parts[1];
  }

  if (!OWNER_REPO_REGEX.test(owner) || !OWNER_REPO_REGEX.test(repo)) {
    throw new Error("Repository owner or name contains invalid characters.");
  }

  return { owner, repo };
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "RepoLens-HackOdisha/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".rb",
  ".php",
  ".json",
  ".yaml",
  ".yml",
  ".toml",
  ".env.example",
  ".md",
]);

function getLanguageFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "TypeScript";
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs"))
    return "JavaScript";
  if (lower.endsWith(".py")) return "Python";
  if (lower.endsWith(".go")) return "Go";
  if (lower.endsWith(".rs")) return "Rust";
  if (lower.endsWith(".java")) return "Java";
  if (lower.endsWith(".json")) return "JSON";
  if (lower.endsWith(".md")) return "Markdown";
  if (lower.endsWith(".yml") || lower.endsWith(".yaml")) return "YAML";
  return "Text";
}

function scoreFilePriority(path: string): number {
  const lower = path.toLowerCase();
  const baseName = lower.split("/").pop() || lower;

  // Skip lockfiles, node_modules, binaries, minified, and generated files
  if (
    lower.includes("node_modules/") ||
    lower.includes("dist/") ||
    lower.includes("build/") ||
    lower.includes(".next/") ||
    lower.includes("out/") ||
    lower.includes("coverage/") ||
    lower.includes("vendor/") ||
    lower.includes("__pycache__/") ||
    lower.endsWith("package-lock.json") ||
    lower.endsWith("yarn.lock") ||
    lower.endsWith("pnpm-lock.yaml") ||
    lower.endsWith("bun.lockb") ||
    lower.endsWith(".lock") ||
    lower.endsWith(".min.js") ||
    lower.endsWith(".min.css") ||
    lower.endsWith(".map") ||
    lower.endsWith(".d.ts")
  ) {
    return -1;
  }

  const dotIdx = lower.lastIndexOf(".");
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : "";
  const hasAllowedExt =
    CODE_EXTENSIONS.has(ext) ||
    lower.endsWith(".env.example") ||
    baseName === "dockerfile";
  if (!hasAllowedExt) return -1;

  // Priority tiers:
  // 1. README
  if (baseName === "readme.md" || baseName === "readme") return 1000;

  // 2. package.json / config files
  if (
    baseName === "package.json" ||
    baseName === "requirements.txt" ||
    baseName === "pyproject.toml" ||
    baseName.startsWith("next.config.") ||
    baseName === "tsconfig.json" ||
    baseName === ".env.example" ||
    baseName.includes("config")
  ) {
    return 900 - path.split("/").length;
  }

  // 3. Entry points (index/main/app/page/layout/server)
  if (
    /^(index|main|app|page|layout|server)\./.test(baseName)
  ) {
    return 800 - path.split("/").length;
  }

  // 4. Auth-related files
  if (
    lower.includes("auth") ||
    lower.includes("session") ||
    lower.includes("login") ||
    lower.includes("oauth") ||
    lower.includes("jwt") ||
    lower.includes("middleware")
  ) {
    return 700 - path.split("/").length;
  }

  // 5. API routes
  if (
    lower.includes("/api/") ||
    lower.startsWith("api/") ||
    baseName.startsWith("route.") ||
    lower.includes("routes/")
  ) {
    return 600 - path.split("/").length;
  }

  // 6. Remaining source files (prefer code over markdown/test)
  let score = 400;
  if (lower.includes("gemini") || lower.includes("ai") || lower.includes("prune")) {
    score += 50;
  }
  if (lower.includes("test") || lower.includes("spec")) {
    score -= 100;
  }
  if (ext === ".md") {
    score -= 80;
  }
  return score - path.split("/").length * 2;
}

export interface GitHubFetchTimings {
  metaMs: number;
  treeMs: number;
  rawMs: number;
}

export async function fetchGitHubRepository(
  owner: string,
  repo: string
): Promise<{
  metadata: RepoMetadata;
  files: AnalyzedFile[];
  totalTreeFiles: number;
  timings: GitHubFetchTimings;
}> {
  const headers = githubHeaders();
  const tMetaStart = performance.now();

  const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
    headers,
    cache: "no-store",
  });

  if (repoRes.status === 404) {
    throw new Error(`Repository "${owner}/${repo}" was not found or is private.`);
  }
  if (repoRes.status === 403) {
    throw new Error("GitHub API rate limit reached. Add GITHUB_TOKEN in .env.local or try again shortly.");
  }
  if (!repoRes.ok) {
    throw new Error(`GitHub API error (${repoRes.status}) while fetching repository.`);
  }

  const repoJson = await repoRes.json();
  const metaMs = Math.round(performance.now() - tMetaStart);
  const defaultBranch: string = repoJson.default_branch || "main";

  const metadata: RepoMetadata = {
    owner,
    repo,
    fullName: repoJson.full_name || `${owner}/${repo}`,
    description: repoJson.description || "No description provided.",
    stars: repoJson.stargazers_count ?? 0,
    forks: repoJson.forks_count ?? 0,
    language: repoJson.language || "Unknown",
    defaultBranch,
    htmlUrl: repoJson.html_url || `https://github.com/${owner}/${repo}`,
    topics: Array.isArray(repoJson.topics) ? repoJson.topics : [],
    license: repoJson.license?.spdx_id || undefined,
  };

  const tTreeStart = performance.now();
  const treeRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
    { headers, cache: "no-store" }
  );

  if (!treeRes.ok) {
    throw new Error(`Failed to read repository file tree (${treeRes.status}).`);
  }

  const treeJson = await treeRes.json();
  const treeMs = Math.round(performance.now() - tTreeStart);
  const blobs: Array<{ path: string; size?: number; type: string }> = Array.isArray(
    treeJson.tree
  )
    ? treeJson.tree.filter((item: { type: string }) => item.type === "blob")
    : [];

  const ranked = blobs
    .map((b) => ({
      path: b.path,
      size: b.size ?? 0,
      priority: scoreFilePriority(b.path),
    }))
    .filter((b) => b.priority > 0 && b.size <= 250_000)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, MAX_FILES);

  const rawHeaders: Record<string, string> = {
    "User-Agent": "RepoLens-HackOdisha/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    rawHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const tRawStart = performance.now();
  const fetched: Array<AnalyzedFile | null> = new Array(ranked.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < ranked.length) {
      const idx = cursor++;
      const item = ranked[idx];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), RAW_FETCH_TIMEOUT_MS);
      try {
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(defaultBranch)}/${item.path
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`;
        const res = await fetch(rawUrl, {
          headers: rawHeaders,
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const content = await res.text();
        fetched[idx] = {
          path: item.path,
          size: item.size,
          content: content.slice(0, MAX_FILE_CHARS),
          language: getLanguageFromPath(item.path),
        };
      } catch {
        // timeout or network error for individual file
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const workerCount = Math.min(RAW_FETCH_CONCURRENCY, ranked.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  const rawMs = Math.round(performance.now() - tRawStart);

  // Enforce ~300k total character budget across all returned files
  const budgetedFiles: AnalyzedFile[] = [];
  let totalChars = 0;
  for (const file of fetched) {
    if (!file) continue;
    if (totalChars >= MAX_TOTAL_CHARS) break;
    const remaining = MAX_TOTAL_CHARS - totalChars;
    const content =
      file.content.length > remaining
        ? file.content.slice(0, remaining)
        : file.content;
    totalChars += content.length;
    budgetedFiles.push({ ...file, content });
  }

  return {
    metadata,
    files: budgetedFiles,
    totalTreeFiles: blobs.length,
    timings: { metaMs, treeMs, rawMs },
  };
}
