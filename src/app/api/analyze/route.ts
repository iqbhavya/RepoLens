import { NextRequest, NextResponse } from "next/server";
import { getCachedAnalysis, setCachedAnalysis } from "@/lib/cache";
import { fetchGitHubRepository, parseGitHubRepoInput } from "@/lib/github";
import { buildStaticInsights } from "@/lib/prune";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { runStaticScanAndGraph } from "@/lib/scanner";
import { RepoAnalysis } from "@/lib/types";

const MAX_REPO_URL_LENGTH = 200;
const MAX_CLIENT_FILE_CHARS = 6_000;

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`analyze:${ip}`, 5, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded: max 5 repository analyses per minute. Try again in ${rate.retryAfterSec}s.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    );
  }

  try {
    const tTotalStart = performance.now();
    const body = await req.json();
    const repoUrl = typeof body?.repoUrl === "string" ? body.repoUrl.trim() : "";

    if (!repoUrl || repoUrl.length > MAX_REPO_URL_LENGTH) {
      return NextResponse.json(
        {
          error: `Repository input must be between 1 and ${MAX_REPO_URL_LENGTH} characters.`,
        },
        { status: 400 }
      );
    }

    const { owner, repo } = parseGitHubRepoInput(repoUrl);
    const cacheKey = `${owner}/${repo}`.toLowerCase();
    const cached = getCachedAnalysis(cacheKey);
    if (cached) {
      const totalMs = Math.round(performance.now() - tTotalStart);
      console.log(`[analyze] cache hit for ${cacheKey} (${totalMs}ms)`);
      return NextResponse.json(cached, {
        status: 200,
        headers: {
          "Server-Timing": `cache;dur=${totalMs}`,
          "X-Cache": "HIT",
        },
      });
    }

    const { metadata, files, totalTreeFiles, timings } =
      await fetchGitHubRepository(owner, repo);

    const tScanStart = performance.now();
    const { findings, securityScore, nodes, edges } = runStaticScanAndGraph(
      metadata,
      files
    );
    const scanMs = Math.round(performance.now() - tScanStart);

    const fileSummaries = files.map((f) => ({
      path: f.path,
      language: f.language,
      lines: f.content.split(/\r?\n/).length,
    }));

    // Phase 1 returns immediately with static summary; Prune insights load via /api/insights.
    const staticInsights = buildStaticInsights(metadata, fileSummaries, findings);

    const response: RepoAnalysis = {
      metadata,
      securityScore,
      totalFilesScanned: files.length,
      totalTreeFiles,
      findings,
      nodes,
      edges,
      architectureSummary: staticInsights.architectureSummary,
      wikiMarkdown: staticInsights.wikiMarkdown,
      pruneUsed: false,
      analyzedFiles: files.map((f, idx) => ({
        ...fileSummaries[idx],
        content: f.content.slice(0, MAX_CLIENT_FILE_CHARS),
      })),
      graphExport: {
        schema: "repolens-graph/v1",
        generatedAt: new Date().toISOString(),
        repository: metadata.fullName,
        summary: staticInsights.architectureSummary,
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.kind,
          path: n.path,
          riskCount: n.riskCount,
        })),
        edges,
        wiki: staticInsights.wikiMarkdown,
      },
    };

    setCachedAnalysis(cacheKey, response);

    const totalMs = Math.round(performance.now() - tTotalStart);
    const serverTiming = [
      `gh_meta;dur=${timings.metaMs}`,
      `gh_tree;dur=${timings.treeMs}`,
      `gh_raw;dur=${timings.rawMs}`,
      `scan_graph;dur=${scanMs}`,
      `total;dur=${totalMs}`,
    ].join(", ");

    console.log(
      `[analyze] ${metadata.fullName}: meta=${timings.metaMs}ms tree=${timings.treeMs}ms raw=${timings.rawMs}ms scan=${scanMs}ms total=${totalMs}ms`
    );

    return NextResponse.json(response, {
      status: 200,
      headers: {
        "Server-Timing": serverTiming,
        "X-Cache": "MISS",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to analyze repository.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
