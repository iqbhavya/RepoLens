# HackOdisha 6.0 — Sponsor Track Evidence & Checklist

This document records which sponsor integrations are implemented in code inside RepoLens and what must be run externally before final Devfolio submission.

## 1. Prune (Implemented in Code)
- **Integration:** Server-side calls to `https://api.withprune.com/v1/chat/completions` in `src/lib/prune.ts`.
- **Configuration:** Reads `PRUNE_API_KEY` and `PRUNE_MODEL` strictly from server environment variables (never exposed to or accepted from the client).
- **Model Routing:** Defaults to `gemini-2.5-flash` when `PRUNE_MODEL` is unset; supports any model configured in your Prune vault.
- **Usage in RepoLens:**
  - `/api/analyze`: Generates the repository architecture overview and security priority summary (`generateRepoInsights`).
  - `/api/chat`: Powers interactive Q&A grounded in the repository summary, static findings, and keyword-matched source file contents (`callPruneChat`).
- **Fallback:** When `PRUNE_API_KEY` is absent or an upstream call fails, RepoLens falls back deterministically to static analysis output and clearly indicates static mode in the UI (`pruneUsed: false`).

## 2. Graphify (External Manual Checklist — Not Integrated in Code)
RepoLens builds its own internal knowledge graph (`repolens-graph/v1`). To qualify for the **Best Use of Graphify** track, complete these steps externally on your RepoLens repository:
- [ ] Connect `iqbhavya/RepoLens` on [graphify.com](https://graphify.com).
- [ ] Generate the Graphify knowledge graph / wiki for the repository.
- [ ] Capture screenshots or links of the Graphify workspace/wiki for `iqbhavya/RepoLens`.
- [ ] Attach the Graphify evidence to your Devfolio submission and explain how it was used during development.

## 3. ArgosX (External Manual Checklist — Not Integrated in Code)
RepoLens includes an internal static CWE scanner, not an ArgosX API integration. To qualify for the **Most Secure Build (ArgosX)** track, complete these steps externally against your deployed RepoLens app:
- [ ] Deploy RepoLens to a public URL (e.g., Vercel).
- [ ] Sign up on [getargosx.com](https://getargosx.com/) and run a security scan against your live deployed RepoLens URL.
- [ ] Review the ArgosX vulnerability report and fix any flagged issues in this repository.
- [ ] Re-scan to verify the updated score and attach the ArgosX scan report/screenshot to your Devfolio submission.
