import { NextRequest, NextResponse } from "next/server";
import { callPruneChat } from "@/lib/prune";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    const repoName = typeof body?.repoName === "string" ? body.repoName : "repository";
    const summary = typeof body?.summary === "string" ? body.summary : "";
    const findingsText =
      typeof body?.findingsText === "string" ? body.findingsText : "";
    const filesText = typeof body?.filesText === "string" ? body.filesText : "";
    const pruneApiKey =
      typeof body?.pruneApiKey === "string" ? body.pruneApiKey : undefined;
    const pruneModel =
      typeof body?.pruneModel === "string" ? body.pruneModel : undefined;

    if (!question || question.length > 1000) {
      return NextResponse.json(
        { error: "Question must be between 1 and 1000 characters." },
        { status: 400 }
      );
    }

    try {
      const result = await callPruneChat(
        [
          {
            role: "system",
            content: `You are RepoLens AI, routed via Prune. Answer questions about "${repoName}" using ONLY the provided knowledge graph context, file list, and security findings. Be concise and cite file paths.`,
          },
          {
            role: "user",
            content: `Context for ${repoName}:\n\nSummary:\n${summary}\n\nAnalyzed Files:\n${filesText}\n\nSecurity Findings:\n${findingsText}\n\nUser Question: ${question}`,
          },
        ],
        pruneApiKey,
        pruneModel
      );

      return NextResponse.json({
        answer: result.content,
        pruneUsed: true,
        model: result.model,
      });
    } catch (err) {
      if (err instanceof Error && err.message === "NO_PRUNE_KEY") {
        return NextResponse.json({
          answer: `**Prune API key not connected yet.** Add your Prune API key in the top bar (or \`PRUNE_API_KEY\` in \`.env.local\`) to route live AI Q&A through \`https://api.withprune.com/v1\`.\n\nBased on the static scan of **${repoName}**:\n${
            findingsText || "No critical vulnerabilities were flagged in the scanned files."
          }`,
          pruneUsed: false,
        });
      }
      throw err;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to process chat request.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
