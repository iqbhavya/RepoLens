import { NextRequest, NextResponse } from "next/server";
import { callPruneChat } from "@/lib/prune";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const MAX_QUESTION_LENGTH = 1000;
const MAX_SUMMARY_CHARS = 3000;
const MAX_FINDINGS_CHARS = 3000;
const MAX_FILE_LIST_CHARS = 3000;
const MAX_MATCHED_FILES_CHARS = 14_000;

interface InputFile {
  path: string;
  content: string;
}

function extractKeywords(question: string): string[] {
  const stopWords = new Set([
    "what",
    "where",
    "when",
    "which",
    "does",
    "this",
    "that",
    "with",
    "from",
    "have",
    "about",
    "how",
    "why",
    "the",
    "and",
    "for",
    "are",
    "file",
    "files",
    "repo",
    "code",
  ]);
  return Array.from(
    new Set(
      question
        .toLowerCase()
        .split(/[^a-z0-9_.-]+/)
        .filter((w) => w.length >= 3 && !stopWords.has(w))
    )
  );
}

function selectRelevantFiles(
  question: string,
  files: InputFile[]
): string {
  if (files.length === 0) return "";
  const keywords = extractKeywords(question);

  const scored = files.map((file) => {
    const pathLower = file.path.toLowerCase();
    const contentLower = file.content.toLowerCase();
    let score = 0;

    for (const kw of keywords) {
      if (pathLower.includes(kw)) score += 10;
      if (contentLower.includes(kw)) score += 3;
    }

    // Slight boost for key entry/auth/config files when keywords are broad
    if (
      pathLower.includes("auth") ||
      pathLower.includes("route.") ||
      pathLower === "package.json" ||
      pathLower === "readme.md"
    ) {
      score += 1;
    }

    return { file, score };
  });

  scored.sort((a, b) => b.score - a.score);

  let budget = MAX_MATCHED_FILES_CHARS;
  const snippets: string[] = [];

  for (const { file } of scored) {
    if (budget <= 200) break;
    const header = `--- ${file.path} ---\n`;
    const maxSnippet = Math.min(3500, budget - header.length);
    if (maxSnippet <= 100) break;
    const body = file.content.slice(0, maxSnippet);
    snippets.push(`${header}${body}`);
    budget -= header.length + body.length + 2;
  }

  return snippets.join("\n\n");
}

function validateCitedPaths(
  answer: string,
  validPaths: Set<string>
): { sanitizedAnswer: string; unverifiedPaths: string[] } {
  if (validPaths.size === 0) {
    return { sanitizedAnswer: answer, unverifiedPaths: [] };
  }

  const pathCandidateRegex =
    /`([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+\.[a-zA-Z0-9]{1,8})`|`([a-zA-Z0-9_.-]+\.(?:ts|tsx|js|jsx|mjs|py|go|rs|java|json|md|yml|yaml))`/g;

  const unverified = new Set<string>();

  const sanitizedAnswer = answer.replace(
    pathCandidateRegex,
    (fullMatch, p1, p2) => {
      const candidate: string = p1 || p2;
      if (!candidate) return fullMatch;
      if (validPaths.has(candidate)) return fullMatch;

      // Allow suffix match if model cited basename of a unique analyzed file
      const matchesSuffix = Array.from(validPaths).some(
        (vp) => vp.endsWith(`/${candidate}`) || vp === candidate
      );
      if (matchesSuffix) return fullMatch;

      unverified.add(candidate);
      return `\`${candidate}\` *(unverified path)*`;
    }
  );

  return {
    sanitizedAnswer,
    unverifiedPaths: Array.from(unverified),
  };
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`chat:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded: max 20 chat requests per minute. Try again in ${rate.retryAfterSec}s.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    );
  }

  try {
    const body = await req.json();
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    const repoName =
      typeof body?.repoName === "string"
        ? body.repoName.slice(0, 120)
        : "repository";
    const summary =
      typeof body?.summary === "string"
        ? body.summary.slice(0, MAX_SUMMARY_CHARS)
        : "";
    const findingsText =
      typeof body?.findingsText === "string"
        ? body.findingsText.slice(0, MAX_FINDINGS_CHARS)
        : "";
    const filesText =
      typeof body?.filesText === "string"
        ? body.filesText.slice(0, MAX_FILE_LIST_CHARS)
        : "";

    const rawFiles: InputFile[] = Array.isArray(body?.files)
      ? body.files
          .filter(
            (f: unknown): f is InputFile =>
              typeof f === "object" &&
              f !== null &&
              typeof (f as InputFile).path === "string" &&
              typeof (f as InputFile).content === "string"
          )
          .slice(0, 40)
      : [];

    if (!question || question.length > MAX_QUESTION_LENGTH) {
      return NextResponse.json(
        {
          error: `Question must be between 1 and ${MAX_QUESTION_LENGTH} characters.`,
        },
        { status: 400 }
      );
    }

    const tStart = performance.now();
    const validPaths = new Set<string>(rawFiles.map((f) => f.path));
    const matchedFilesContext = selectRelevantFiles(question, rawFiles);

    try {
      const result = await callPruneChat(
        [
          {
            role: "system",
            content: `You are RepoLens AI, routed via Prune. Answer questions about "${repoName}" using ONLY the provided summary, file list, security findings, and source snippets.
CRITICAL: Cite ONLY exact file paths that appear in the Analyzed Files list below. Never invent or guess file paths.`,
          },
          {
            role: "user",
            content: `Context for ${repoName}:

Summary:
${summary}

Analyzed Files:
${filesText}

Security Findings:
${findingsText}

Relevant File Contents:
${matchedFilesContext || "(No source snippets matched)"}

User Question: ${question}`,
          },
        ],
        25_000
      );

      const { sanitizedAnswer, unverifiedPaths } = validateCitedPaths(
        result.content,
        validPaths
      );
      const pruneMs = Math.round(performance.now() - tStart);
      console.log(`[chat] ${repoName}: pruneUsed=true dur=${pruneMs}ms`);

      return NextResponse.json(
        {
          answer: sanitizedAnswer,
          pruneUsed: true,
          model: result.model,
          unverifiedPaths,
        },
        {
          headers: { "Server-Timing": `prune;dur=${pruneMs}` },
        }
      );
    } catch (err) {
      const pruneMs = Math.round(performance.now() - tStart);
      if (
        err instanceof Error &&
        (err.message === "NO_PRUNE_KEY" || err.message === "PRUNE_TIMEOUT")
      ) {
        const reason =
          err.message === "PRUNE_TIMEOUT"
            ? "Prune request timed out after 25s — showing static scan fallback."
            : "Static mode — Prune key not configured on server. Set `PRUNE_API_KEY` in `.env.local` on the server to enable live AI Q&A via `https://api.withprune.com/v1`.";
        console.log(
          `[chat] ${repoName}: fallback (${err.message}) dur=${pruneMs}ms`
        );
        return NextResponse.json(
          {
            answer: `**${reason}**\n\nBased on the static scan of **${repoName}**:\n${
              findingsText ||
              "No critical vulnerabilities were flagged in the scanned files."
            }`,
            pruneUsed: false,
            unverifiedPaths: [],
          },
          {
            headers: { "Server-Timing": `prune;dur=${pruneMs}` },
          }
        );
      }
      throw err;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to process chat request.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
