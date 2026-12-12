import { RepoAnalysis } from "./types";

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 20;

interface CacheEntry {
  data: RepoAnalysis;
  expiresAt: number;
}

// NOTE: In-memory cache is per-process and NOT shared across serverless instances.
// It speeds up repeat analyses hitting the same warm instance; cold instances recompute.
const analyzeCache = new Map<string, CacheEntry>();

export function getCachedAnalysis(repoKey: string): RepoAnalysis | null {
  const key = repoKey.toLowerCase();
  const entry = analyzeCache.get(key);
  if (!entry) return null;

  if (Date.now() >= entry.expiresAt) {
    analyzeCache.delete(key);
    return null;
  }

  return entry.data;
}

export function setCachedAnalysis(repoKey: string, data: RepoAnalysis): void {
  const key = repoKey.toLowerCase();
  if (analyzeCache.has(key)) {
    analyzeCache.delete(key);
  } else if (analyzeCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = analyzeCache.keys().next().value;
    if (oldestKey !== undefined) {
      analyzeCache.delete(oldestKey);
    }
  }

  analyzeCache.set(key, {
    data,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}
