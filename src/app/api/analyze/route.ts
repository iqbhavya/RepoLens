import { NextRequest, NextResponse } from "next/server";
import { fetchGitHubRepository, parseGitHubRepoInput } from "@/lib/github";
import { generateRepoInsights } from "@/lib/prune";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { runStaticScanAndGraph } from "@/lib/scanner";
import { RepoAnalysis } from "@/lib/types";

const MAX_REPO_URL_LENGTH = 200;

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
    const { metadata, files, totalTreeFiles } = await fetchGitHubRepository(
      owner,
      repo
    );

    const { findings, securityScore, nodes, edges } = runStaticScanAndGraph(
      metadata,
      files
    );

    const insights = await generateRepoInsights(metadata, files, findings);

    const response: RepoAnalysis = {
      metadata,
      securityScore,
      totalFilesScanned: files.length,
      totalTreeFiles,
      findings,
      nodes,
      edges,
      architectureSummary: insights.architectureSummary,
      wikiMarkdown: insights.wikiMarkdown,
      pruneUsed: insights.usedPrune,
      pruneModel: insights.model,
      analyzedFiles: files.map((f) => ({
        path: f.path,
        language: f.language,
        lines: f.content.split(/\r?\n/).length,
        content: f.content,
      })),
      graphExport: {
        schema: "repolens-graph/v1",
        generatedAt: new Date().toISOString(),
        repository: metadata.fullName,
        summary: insights.architectureSummary,
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.kind,
          path: n.path,
          riskCount: n.riskCount,
        })),
        edges,
        wiki: insights.wikiMarkdown,
      },
    };

    return NextResponse.json(response, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to analyze repository.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
