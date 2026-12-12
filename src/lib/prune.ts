import { RepoMetadata, SecurityFinding } from "./types";

const PRUNE_BASE_URL = "https://api.withprune.com/v1";
const INSIGHTS_TIMEOUT_MS = 15_000;
const CHAT_TIMEOUT_MS = 25_000;

function getPruneConfig(): { apiKey: string; model: string } {
  return {
    apiKey: (process.env.PRUNE_API_KEY || "").trim(),
    model: (process.env.PRUNE_MODEL || "gemini-2.5-flash").trim(),
  };
}

export interface PruneResult {
  architectureSummary: string;
  wikiMarkdown: string;
  usedPrune: boolean;
  model?: string;
}

export interface FileSummaryInput {
  path: string;
  language: string;
  lines: number;
}

export async function callPruneChat(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  timeoutMs = CHAT_TIMEOUT_MS
): Promise<{ content: string; model: string }> {
  const { apiKey, model } = getPruneConfig();
  if (!apiKey) {
    throw new Error("NO_PRUNE_KEY");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${PRUNE_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: 2500,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("PRUNE_TIMEOUT");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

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
      `Prune returned an empty response (model: ${model}, finish_reason: ${finishReason}). Raw shape: ${preview}`
    );
  }

  return { content, model: data?.model || model };
}

export function buildStaticInsights(
  metadata: RepoMetadata,
  files: FileSummaryInput[],
  findings: SecurityFinding[]
): PruneResult {
  const fileList = files
    .map((f) => `- ${f.path} (${f.language}, ${f.lines} lines)`)
    .join("\n");

  const findingSummary =
    findings.length > 0
      ? findings
          .slice(0, 10)
          .map((f) => `- [${f.severity.toUpperCase()}] ${f.title} at ${f.file}:${f.line}`)
          .join("\n")
      : "No static security issues detected in the scanned files.";

  const architectureSummary = `${metadata.fullName} is a ${metadata.language} repository (${metadata.stars} stars) with ${files.length} prioritized source/config files analyzed. ${
    findings.length === 0
      ? "Static security checks passed with zero high-risk sinks detected."
      : `Static analysis flagged ${findings.length} potential security issue(s) across ${
          new Set(findings.map((f) => f.file)).size
        } file(s).`
  }`;

  const wikiMarkdown = `# ${metadata.fullName} — Architecture & Security Wiki

## Overview
${metadata.description}

## Key Modules Analyzed
${fileList}

## Security Posture
${findingSummary}
`;

  return {
    architectureSummary,
    wikiMarkdown,
    usedPrune: false,
  };
}

export async function generateRepoInsights(
  metadata: RepoMetadata,
  files: FileSummaryInput[],
  findings: SecurityFinding[]
): Promise<PruneResult> {
  const staticResult = buildStaticInsights(metadata, files, findings);
  const { apiKey } = getPruneConfig();
  if (!apiKey) {
    return staticResult;
  }

  const fileList = files
    .map((f) => `- ${f.path} (${f.language}, ${f.lines} lines)`)
    .join("\n");

  const findingSummary =
    findings.length > 0
      ? findings
          .slice(0, 10)
          .map((f) => `- [${f.severity.toUpperCase()}] ${f.title} at ${f.file}:${f.line}`)
          .join("\n")
      : "No static security issues detected in the scanned files.";

  try {
    const prompt = `You are a senior software architect and application security engineer.
Analyze this GitHub repository and produce a concise, high-signal markdown summary with two sections:
1. **Architecture Overview** (2-4 sentences explaining how the codebase is structured and how data flows).
2. **Top Security & Engineering Priorities** (bullet points based on the findings below).

Repository: ${metadata.fullName} (${metadata.language})
Description: ${metadata.description}
Files analyzed:
${fileList.slice(0, 4000)}

Static findings:
${findingSummary.slice(0, 2000)}`;

    const result = await callPruneChat(
      [
        {
          role: "system",
          content:
            "Be concise, technical, and cite only exact file paths from the provided list.",
        },
        { role: "user", content: prompt },
      ],
      INSIGHTS_TIMEOUT_MS
    );

    return {
      architectureSummary: result.content,
      wikiMarkdown: `# ${metadata.fullName} — Architecture & Security Wiki\n\n${result.content}\n\n## Analyzed Files\n${fileList}`,
      usedPrune: true,
      model: result.model,
    };
  } catch {
    return staticResult;
  }
}
