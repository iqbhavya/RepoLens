"use client";

import React from "react";

interface MarkdownViewProps {
  content: string;
  className?: string;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#FAFAFA]">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          className="inline-block rounded-[4px] bg-white/[0.06] border border-white/10 px-1.5 py-0.5 text-xs font-mono text-[#FAFAFA] align-baseline"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * Safe, zero-XSS React markdown renderer (never uses dangerouslySetInnerHTML).
 */
export default function MarkdownView({
  content,
  className = "",
}: MarkdownViewProps) {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      elements.push(
        <pre
          key={`code-${i}`}
          className="my-3 rounded-[8px] bg-[#111113] border border-white/8 p-3.5 text-xs font-mono text-[#FAFAFA] overflow-x-auto leading-relaxed"
        >
          {codeLines.join("\n")}
        </pre>
      );
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|/.test(lines[i + 1].trim())
    ) {
      const headers = parseTableRow(trimmed);
      i += 2; // skip separator line
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      elements.push(
        <div
          key={`table-${i}`}
          className="my-4 overflow-x-auto rounded-[8px] border border-white/8 bg-[#111113]"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/8 text-xs font-mono uppercase tracking-wider text-[#71717A]">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3.5 py-2.5 font-medium">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-white/[0.02]">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3.5 py-2.5 text-[#A1A1AA]">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (!trimmed) {
      elements.push(<div key={`sp-${i}`} className="h-2.5" />);
      i += 1;
      continue;
    }

    if (trimmed.startsWith("### ")) {
      elements.push(
        <h4
          key={i}
          className="text-base font-semibold text-[#FAFAFA] mt-5 mb-1.5 tracking-tight"
        >
          {renderInline(trimmed.slice(4))}
        </h4>
      );
    } else if (trimmed.startsWith("## ")) {
      elements.push(
        <h3
          key={i}
          className="text-lg font-semibold text-[#FAFAFA] mt-6 mb-2 pb-1.5 border-b border-white/8 tracking-tight"
        >
          {renderInline(trimmed.slice(3))}
        </h3>
      );
    } else if (trimmed.startsWith("# ")) {
      elements.push(
        <h2
          key={i}
          className="text-xl font-semibold text-[#FAFAFA] mt-2 mb-3 tracking-tight"
        >
          {renderInline(trimmed.slice(2))}
        </h2>
      );
    } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      elements.push(
        <div
          key={i}
          className="flex items-start gap-2.5 pl-1 my-1 text-sm text-[#A1A1AA]"
        >
          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#A3E635] shrink-0" />
          <span className="leading-relaxed">{renderInline(trimmed.slice(2))}</span>
        </div>
      );
    } else if (/^\d+\.\s/.test(trimmed)) {
      const match = trimmed.match(/^(\d+\.)\s(.*)$/);
      elements.push(
        <div
          key={i}
          className="flex items-start gap-2.5 pl-1 my-1 text-sm text-[#A1A1AA]"
        >
          <span className="font-mono text-xs text-[#A3E635] mt-0.5 shrink-0">
            {match?.[1]}
          </span>
          <span className="leading-relaxed">
            {renderInline(match?.[2] || trimmed)}
          </span>
        </div>
      );
    } else {
      elements.push(
        <p key={i} className="text-sm text-[#A1A1AA] leading-relaxed my-1.5">
          {renderInline(trimmed)}
        </p>
      );
    }

    i += 1;
  }

  return <div className={`text-sm ${className}`}>{elements}</div>;
}
