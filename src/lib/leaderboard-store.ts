import { getRedis } from "@/lib/redis";
import { resolveBrandId } from "@/data/api-models";
import type { AiBrandId } from "@/data/ai-map-logos";

/**
 * Global LLM intelligence leaderboard, sourced from aistupidlevel.info's
 * public dashboard API (their backend is MIT-licensed open source; no key
 * required). They re-benchmark ~22 frontier models every hour (canary) /
 * 4 hours (full suite), so scores are genuinely live.
 *
 * We poll server-side and cache in Redis so the page never hits the third
 * party directly: cron (`/api/cron/leaderboard`) refreshes on a schedule and
 * `getLeaderboard()` lazily refreshes when the cache is older than
 * STALE_AFTER_MS, which keeps the feature working on hosts without cron.
 * Upstream outages never break the page — the last good payload is served
 * with `stale: true`.
 */

export type LeaderboardEntry = {
  rank: number;
  /** Upstream model slug, e.g. "claude-fable-5". */
  modelId: string;
  displayName: string;
  provider: string;
  brandId: AiBrandId;
  /** 0-100 combined benchmark score. */
  score: number;
  trend: string;
  status: string;
  confidenceLower: number | null;
  confidenceUpper: number | null;
  lastUpdated: string | null;
};

export type LeaderboardAlert = {
  name: string;
  provider: string;
  issue: string;
  severity: string;
  detectedAt: string;
};

export type LeaderboardGlobalIndex = {
  score: number;
  trend: string;
  performingWell: number;
  totalModels: number;
};

export type LeaderboardPayload = {
  entries: LeaderboardEntry[];
  globalIndex: LeaderboardGlobalIndex | null;
  alerts: LeaderboardAlert[];
  /** Epoch ms when the payload was last fetched from upstream. */
  fetchedAt: number;
  /** True when serving an old cache because the latest refresh failed. */
  stale: boolean;
};

const TOP_N = 20;
const STALE_AFTER_MS = 45 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;
// Safety expiry only; freshness is governed by STALE_AFTER_MS + lazy refresh.
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 3;

const PAYLOAD_KEY = "leaderboard:top20";

const SOURCE_BASE = (
  process.env.LEADERBOARD_SOURCE_URL ?? "https://aistupidlevel.info"
).replace(/\/$/, "");

/** Provider ids used by the upstream API that differ from our brand ids. */
const PROVIDER_BRAND_HINTS: Record<string, AiBrandId> = {
  kimi: "moonshot",
  glm: "zhipu",
  zai: "zhipu",
  spacexai: "xai",
};

/** Well-known name fragments -> preferred casing for display. */
const DISPLAY_NAME_TOKENS: Record<string, string> = {
  gpt: "GPT",
  claude: "Claude",
  gemini: "Gemini",
  grok: "Grok",
  kimi: "Kimi",
  glm: "GLM",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  llama: "Llama",
  mistral: "Mistral",
  codex: "Codex",
  opus: "Opus",
  sonnet: "Sonnet",
  haiku: "Haiku",
  fable: "Fable",
  sol: "Sol",
  terra: "Terra",
  luna: "Luna",
  pro: "Pro",
  max: "Max",
  mini: "Mini",
  flash: "Flash",
  lite: "Lite",
  preview: "Preview",
  code: "Code",
  muse: "Muse",
  spark: "Spark",
};

function prettifyModelName(slug: string): string {
  return slug
    .split(/[-\s]+/)
    .filter(Boolean)
    .map((token) => {
      const known = DISPLAY_NAME_TOKENS[token.toLowerCase()];
      if (known) return known;
      // Keep version-ish tokens ("5", "5.6", "k3", "v4") as-is, uppercase k/v prefix.
      if (/^\d/.test(token)) return token;
      if (/^[kv]\d/i.test(token)) return token.toUpperCase();
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join(" ");
}

function resolveLeaderboardBrand(
  provider: string,
  modelId: string,
): AiBrandId {
  const hint = PROVIDER_BRAND_HINTS[provider.toLowerCase()];
  if (hint) return hint;
  return resolveBrandId(modelId);
}

type UpstreamScoreRow = {
  name?: string;
  provider?: string;
  score?: number;
  currentScore?: number;
  trend?: string;
  status?: string;
  confidenceLower?: number;
  confidenceUpper?: number;
  lastUpdated?: string;
};

type UpstreamGlobalIndex = {
  current?: { globalScore?: number };
  trend?: string;
  performingWell?: number;
  totalModels?: number;
};

async function fetchJson<T>(path: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(`${SOURCE_BASE}${path}`, {
      headers: { accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Pull the latest scores from upstream and rewrite the cache. Throws when the
 * scores endpoint fails entirely (global index / alerts are optional extras).
 */
export async function refreshLeaderboard(): Promise<{
  count: number;
  fetchedAt: number;
}> {
  const [scoresRes, globalRes, alertsRes] = await Promise.all([
    fetchJson<{ success?: boolean; data?: UpstreamScoreRow[] }>(
      "/api/dashboard/scores",
    ),
    fetchJson<{ success?: boolean; data?: UpstreamGlobalIndex }>(
      "/api/dashboard/global-index",
    ),
    fetchJson<{ success?: boolean; data?: LeaderboardAlert[] }>(
      "/api/dashboard/alerts",
    ),
  ]);

  const rows = Array.isArray(scoresRes?.data) ? scoresRes.data : null;
  if (!rows || rows.length === 0) {
    throw new Error("leaderboard upstream returned no scores");
  }

  const entries: LeaderboardEntry[] = rows
    .filter((row) => {
      const score = row.currentScore ?? row.score;
      return (
        typeof row.name === "string" &&
        typeof score === "number" &&
        Number.isFinite(score)
      );
    })
    .map((row) => {
      const modelId = row.name as string;
      const provider = row.provider ?? "unknown";
      return {
        rank: 0,
        modelId,
        displayName: prettifyModelName(modelId),
        provider,
        brandId: resolveLeaderboardBrand(provider, modelId),
        score: Math.round((row.currentScore ?? row.score) as number),
        trend: row.trend ?? "stable",
        status: row.status ?? "unknown",
        confidenceLower:
          typeof row.confidenceLower === "number"
            ? Math.round(row.confidenceLower)
            : null,
        confidenceUpper:
          typeof row.confidenceUpper === "number"
            ? Math.round(row.confidenceUpper)
            : null,
        lastUpdated: row.lastUpdated ?? null,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_N)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));

  const globalIndex: LeaderboardGlobalIndex | null = globalRes?.data
    ? {
        score: Math.round(globalRes.data.current?.globalScore ?? 0),
        trend: globalRes.data.trend ?? "stable",
        performingWell: globalRes.data.performingWell ?? 0,
        totalModels: globalRes.data.totalModels ?? 0,
      }
    : null;

  const alerts = Array.isArray(alertsRes?.data)
    ? alertsRes.data
        .filter(
          (alert) =>
            alert && typeof alert.name === "string" && Boolean(alert.issue),
        )
        .slice(0, 10)
    : [];

  const payload: LeaderboardPayload = {
    entries,
    globalIndex,
    alerts,
    fetchedAt: Date.now(),
    stale: false,
  };

  await getRedis().set(PAYLOAD_KEY, payload, { ex: CACHE_TTL_SECONDS });
  return { count: entries.length, fetchedAt: payload.fetchedAt };
}

async function readCache(): Promise<LeaderboardPayload | null> {
  const stored = await getRedis().get<LeaderboardPayload>(PAYLOAD_KEY);
  if (!stored || !Array.isArray(stored.entries)) return null;
  return stored;
}

/** In-flight dedup so concurrent reads trigger at most one upstream fetch. */
let inflightRefresh: Promise<void> | null = null;

async function refreshOnce(): Promise<void> {
  if (!inflightRefresh) {
    inflightRefresh = refreshLeaderboard()
      .then(() => undefined)
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

/**
 * Read the cached leaderboard, lazily refreshing when missing or stale.
 * Never throws: on upstream failure serves the last good payload flagged
 * `stale`, or an empty payload when nothing was ever cached.
 */
export async function getLeaderboard(): Promise<LeaderboardPayload> {
  const cached = await readCache();
  const isFresh =
    cached && Date.now() - cached.fetchedAt < STALE_AFTER_MS;

  if (isFresh) {
    return cached;
  }

  try {
    await refreshOnce();
    const refreshed = await readCache();
    if (refreshed) return refreshed;
  } catch (error) {
    console.warn("[leaderboard] refresh failed, serving stale cache", error);
  }

  if (cached) {
    return { ...cached, stale: true };
  }
  return {
    entries: [],
    globalIndex: null,
    alerts: [],
    fetchedAt: 0,
    stale: true,
  };
}
