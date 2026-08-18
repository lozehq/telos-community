import { getRedis } from "@/lib/redis";

/**
 * IP risk intelligence: is this IP a VPN / proxy / Tor exit / datacenter?
 *
 * Uses the free ipapi.is endpoint (no API key required) with a 7-day Redis
 * cache so the dashboard stays fast and we stay well under the free rate
 * limit. All lookups are best-effort with a short timeout — a failed lookup
 * returns null and never blocks a page or a request.
 */

const IPINFO_KEY = (ip: string) => `assoc:ipinfo:${ip}`;
const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const LOOKUP_TIMEOUT_MS = 2500;

export type IpIntel = {
  vpn: boolean;
  proxy: boolean;
  tor: boolean;
  /** Datacenter / hosting range — normal users rarely sit on these. */
  datacenter: boolean;
  asn: string;
  org: string;
  checkedAt: number;
};

/** Parse the ipapi.is payload defensively (field names have shifted before). */
function parseIntel(data: Record<string, unknown>): IpIntel {
  const bool = (...values: unknown[]) =>
    values.some((value) => value === true || value === "true" || value === 1);
  const asn = data.asn as { asn?: number; org?: string } | undefined;
  const company = data.company as { name?: string } | undefined;
  return {
    vpn: bool(data.is_vpn, data.vpn),
    proxy: bool(data.is_proxy, data.proxy),
    tor: bool(data.is_tor, data.tor),
    datacenter: bool(data.is_datacenter, data.datacenter, data.hosting),
    asn: asn?.asn ? `AS${asn.asn}` : "",
    org: asn?.org ?? company?.name ?? "",
    checkedAt: Date.now(),
  };
}

/**
 * Look up one IP's risk profile. Cached for 7 days; pass `refresh: true` to
 * force a re-check. Returns null on any failure (offline, rate-limited, etc.).
 */
export async function getIpIntel(
  ip: string,
  options?: { refresh?: boolean },
): Promise<IpIntel | null> {
  const value = ip.trim();
  if (!value || value === "unknown") return null;
  const redis = getRedis();

  if (!options?.refresh) {
    try {
      const cached = await redis.get<IpIntel>(IPINFO_KEY(value));
      if (cached && typeof cached.checkedAt === "number") return cached;
    } catch {
      // fall through to a live lookup
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
    const response = await fetch(
      `https://api.ipapi.is/?q=${encodeURIComponent(value)}`,
      { signal: controller.signal, cache: "no-store" },
    );
    clearTimeout(timer);
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    if (!data || data.ip === undefined) return null;
    const intel = parseIntel(data);
    await redis.set(IPINFO_KEY(value), intel, { ex: CACHE_TTL_SECONDS });
    return intel;
  } catch {
    return null;
  }
}

/**
 * Enrich a bounded set of IPs (cache-first, live lookup on miss). Used by the
 * admin console for the riskiest rows only, so page loads stay fast and the
 * free API quota is preserved.
 */
export async function getIpIntelMap(
  ips: string[],
  options?: { maxLive?: number },
): Promise<Record<string, IpIntel | null>> {
  const maxLive = options?.maxLive ?? 20;
  const result: Record<string, IpIntel | null> = {};
  let liveUsed = 0;

  // Cached entries first (cheap), then a bounded number of live lookups.
  const redis = getRedis();
  const misses: string[] = [];
  for (const ip of ips) {
    try {
      const cached = await redis.get<IpIntel>(IPINFO_KEY(ip));
      if (cached && typeof cached.checkedAt === "number") {
        result[ip] = cached;
      } else {
        misses.push(ip);
      }
    } catch {
      misses.push(ip);
    }
  }

  await Promise.all(
    misses.map(async (ip) => {
      if (liveUsed >= maxLive) {
        result[ip] = null;
        return;
      }
      liveUsed += 1;
      result[ip] = await getIpIntel(ip);
    }),
  );
  return result;
}
