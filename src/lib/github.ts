import { AnalyzedFile, RepoMetadata } from "./types";

const OWNER_REPO_REGEX = /^[a-zA-Z0-9_.-]{1,100}$/;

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
  if (
    lower.includes("node_modules/") ||
    lower.includes("dist/") ||
    lower.includes("build/") ||
    lower.includes(".next/") ||
    lower.includes("vendor/") ||
    lower.endsWith("package-lock.json") ||
    lower.endsWith("yarn.lock") ||
    lower.endsWith("pnpm-lock.yaml") ||
    lower.endsWith(".min.js")
  ) {
    return -1;
  }

  const hasAllowedExt =
    CODE_EXTENSIONS.has(lower.slice(lower.lastIndexOf("."))) ||
    lower.endsWith("dockerfile");
  if (!hasAllowedExt) return -1;

  let score = 10;
  if (lower === "readme.md") score += 60;
  if (lower === "package.json" || lower === "requirements.txt" || lower === "pyproject.toml") {
    score += 55;
  }
  if (lower.includes("auth") || lower.includes("security") || lower.includes("middleware")) {
    score += 50;
  }
  if (lower.includes("/api/") || lower.startsWith("api/") || lower.includes("route")) {
    score += 45;
  }
  if (lower.includes("server") || lower.includes("index.") || lower.includes("app.") || lower.includes("main.")) {
    score += 40;
  }
  if (lower.includes("config") || lower.includes(".env")) score += 30;
  if (lower.includes("test") || lower.includes("spec")) score -= 10;
  const depth = path.split("/").length;
  score -= depth * 2;
  return score;
}

export async function fetchGitHubRepository(
  owner: string,
  repo: string
): Promise<{
  metadata: RepoMetadata;
  files: AnalyzedFile[];
  totalTreeFiles: number;
}> {
  const headers = githubHeaders();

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

  const treeRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
    { headers, cache: "no-store" }
  );

  if (!treeRes.ok) {
    throw new Error(`Failed to read repository file tree (${treeRes.status}).`);
  }

  const treeJson = await treeRes.json();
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
    .filter((b) => b.priority > 0 && b.size <= 120_000)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 18);

  const fetched = await Promise.all(
    ranked.map(async (item): Promise<AnalyzedFile | null> => {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(defaultBranch)}/${item.path
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`;
        const res = await fetch(rawUrl, {
          headers: { "User-Agent": "RepoLens-HackOdisha/1.0" },
          cache: "no-store",
        });
        if (!res.ok) return null;
        const content = await res.text();
        return {
          path: item.path,
          size: item.size,
          content: content.slice(0, 25_000),
          language: getLanguageFromPath(item.path),
        };
      } catch {
        return null;
      }
    })
  );

  return {
    metadata,
    files: fetched.filter((f): f is AnalyzedFile => f !== null),
    totalTreeFiles: blobs.length,
  };
}
