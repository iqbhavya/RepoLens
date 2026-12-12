import { NextRequest, NextResponse } from "next/server";
import { fetchGitHubRepository, parseGitHubRepoInput } from "@/lib/github";
import { generateRepoInsights } from "@/lib/prune";
import { runStaticScanAndGraph } from "@/lib/scanner";
import { RepoAnalysis } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const repoUrl = typeof body?.repoUrl === "string" ? body.repoUrl : "";
    const pruneApiKey =
      typeof body?.pruneApiKey === "string" ? body.pruneApiKey : undefined;
    const pruneModel =
      typeof body?.pruneModel === "string" ? body.pruneModel : undefined;

    const { owner, repo } = parseGitHubRepoInput(repoUrl);
    const { metadata, files, totalTreeFiles } = await fetchGitHubRepository(
      owner,
      repo
    );

    const { findings, securityScore, nodes, edges } = runStaticScanAndGraph(
      metadata,
      files
    );

    const insights = await generateRepoInsights(
      metadata,
      files,
      findings,
      pruneApiKey,
      pruneModel
    );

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
      })),
      graphifyExport: {
        schema: "graphify/v1",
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
