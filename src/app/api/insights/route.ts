import { NextRequest, NextResponse } from "next/server";
import { FileSummaryInput, generateRepoInsights } from "@/lib/prune";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { RepoMetadata, SecurityFinding } from "@/lib/types";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`insights:${ip}`, 10, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded: max 10 insight requests per minute. Try again in ${rate.retryAfterSec}s.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    );
  }

  try {
    const tStart = performance.now();
    const body = await req.json();

    const metadata = body?.metadata as RepoMetadata | undefined;
    if (!metadata || typeof metadata.fullName !== "string") {
      return NextResponse.json(
        { error: "Missing repository metadata." },
        { status: 400 }
      );
    }

    const files: FileSummaryInput[] = Array.isArray(body?.files)
      ? body.files
          .filter(
            (f: unknown): f is FileSummaryInput =>
              typeof f === "object" &&
              f !== null &&
              typeof (f as FileSummaryInput).path === "string"
          )
          .slice(0, 40)
      : [];

    const findings: SecurityFinding[] = Array.isArray(body?.findings)
      ? body.findings.slice(0, 30)
      : [];

    const insights = await generateRepoInsights(metadata, files, findings);
    const pruneMs = Math.round(performance.now() - tStart);

    console.log(
      `[insights] ${metadata.fullName}: pruneUsed=${insights.usedPrune} dur=${pruneMs}ms`
    );

    return NextResponse.json(
      {
        architectureSummary: insights.architectureSummary,
        wikiMarkdown: insights.wikiMarkdown,
        pruneUsed: insights.usedPrune,
        pruneModel: insights.model,
      },
      {
        status: 200,
        headers: {
          "Server-Timing": `prune;dur=${pruneMs}`,
        },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to generate insights.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
