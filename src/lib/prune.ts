import { AnalyzedFile, RepoMetadata, SecurityFinding } from "./types";

const PRUNE_BASE_URL = "https://api.withprune.com/v1";
const DEFAULT_PRUNE_MODEL = process.env.PRUNE_MODEL || "gemini-2.5-flash";

export interface PruneResult {
  architectureSummary: string;
  wikiMarkdown: string;
  usedPrune: boolean;
  model?: string;
}

export async function callPruneChat(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  apiKey?: string,
  model?: string
): Promise<{ content: string; model: string }> {
  const resolvedKey = (apiKey || process.env.PRUNE_API_KEY || "").trim();
  if (!resolvedKey) {
    throw new Error("NO_PRUNE_KEY");
  }

  const chosenModel = (model || DEFAULT_PRUNE_MODEL).trim();

  const res = await fetch(`${PRUNE_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${resolvedKey}`,
    },
    body: JSON.stringify({
      model: chosenModel,
      messages,
      temperature: 0.2,
      max_tokens: 2500,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Prune API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const rawMessage = data?.choices?.[0]?.message;
  let content = "";

  if (typeof rawMessage?.content === "string") {
    content = rawMessage.content.trim();
  } else if (Array.isArray(rawMessage?.content)) {
    content = rawMessage.content
      .map((part: { text?: string }) => part?.text || "")
      .join("")
      .trim();
  }

  if (!content && typeof rawMessage?.reasoning_content === "string") {
    content = rawMessage.reasoning_content.trim();
  }
  if (!content && typeof data?.choices?.[0]?.text === "string") {
    content = data.choices[0].text.trim();
  }
  if (!content && typeof data?.output_text === "string") {
    content = data.output_text.trim();
  }
  if (!content && Array.isArray(data?.candidates?.[0]?.content?.parts)) {
    content = data.candidates[0].content.parts
      .map((part: { text?: string }) => part?.text || "")
      .join("")
      .trim();
  }

  if (!content) {
    const finishReason =
      data?.choices?.[0]?.finish_reason ||
      data?.candidates?.[0]?.finishReason ||
      "unknown";
    const preview = JSON.stringify(data).slice(0, 350);
    throw new Error(
      `Prune returned an empty response (model: ${chosenModel}, finish_reason: ${finishReason}). Raw shape: ${preview}`
    );
  }

  return { content, model: data?.model || chosenModel };
}

export async function generateRepoInsights(
  metadata: RepoMetadata,
  files: AnalyzedFile[],
  findings: SecurityFinding[],
  apiKey?: string,
  model?: string
): Promise<PruneResult> {
  const fileList = files
    .map((f) => `- ${f.path} (${f.language}, ${f.content.split(/\r?\n/).length} lines)`)
    .join("\n");

  const findingSummary =
    findings.length > 0
      ? findings
          .slice(0, 8)
          .map((f) => `- [${f.severity.toUpperCase()}] ${f.title} at ${f.file}:${f.line}`)
          .join("\n")
      : "No static security issues detected in the scanned files.";

  const fallbackSummary = `${metadata.fullName} is a ${metadata.language} repository (${metadata.stars} stars) with ${files.length} prioritized source/config files analyzed. ${
    findings.length === 0
      ? "Static security checks passed with zero high-risk sinks detected."
      : `Static analysis flagged ${findings.length} potential security issue(s) across ${
          new Set(findings.map((f) => f.file)).size
        } file(s).`
  }`;

  const fallbackWiki = `# ${metadata.fullName} — Knowledge Graph Wiki

## Overview
${metadata.description}

## Key Modules Analyzed
${fileList}

## Security Posture
${findingSummary}
`;

  const resolvedKey = (apiKey || process.env.PRUNE_API_KEY || "").trim();
  if (!resolvedKey) {
    return {
      architectureSummary: fallbackSummary,
      wikiMarkdown: fallbackWiki,
      usedPrune: false,
    };
  }

  try {
    const prompt = `You are a senior software architect and application security engineer.
Analyze this GitHub repository and produce a concise, high-signal markdown summary with two sections:
1. **Architecture Overview** (2-4 sentences explaining how the codebase is structured and how data flows).
2. **Top Security & Engineering Priorities** (bullet points based on the findings below).

Repository: ${metadata.fullName} (${metadata.language})
Description: ${metadata.description}
Files analyzed:
${fileList}

Static findings:
${findingSummary}`;

    const result = await callPruneChat(
      [
        {
          role: "system",
          content: "Be concise, technical, and cite exact file paths from the provided list.",
        },
        { role: "user", content: prompt },
      ],
      resolvedKey,
      model
    );

    return {
      architectureSummary: result.content,
      wikiMarkdown: `# ${metadata.fullName} — Prune + Graphify Wiki\n\n${result.content}\n\n## Analyzed Files\n${fileList}`,
      usedPrune: true,
      model: result.model,
    };
  } catch {
    return {
      architectureSummary: fallbackSummary,
      wikiMarkdown: fallbackWiki,
      usedPrune: false,
    };
  }
}
