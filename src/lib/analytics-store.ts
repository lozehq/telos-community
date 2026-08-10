import { randomUUID } from "node:crypto";
import path from "node:path";
import { promises as fileSystem } from "node:fs";
import { getDataDirectoryPath, readJsonFile, writeJsonFile } from "@/lib/json-store";
import { lookupGeo } from "@/lib/geoip";

export type PageViewRecord = {
  id: string;
  path: string;
  method: string;
  ip: string;
  ipHash: string;
  country: string;
  region: string;
  city: string;
  userAgent: string;
  referer: string;
  createdAt: string;
};

type AnalyticsDatabaseFile = {
  pageViews: PageViewRecord[];
};

const ANALYTICS_FILE_NAME = "analytics.json";
const EMPTY_ANALYTICS: AnalyticsDatabaseFile = { pageViews: [] };
const MAX_STORED_PAGE_VIEWS = 5000;

function hashIpAddress(ipAddress: string): string {
  let hashValue = 0;
  for (let index = 0; index < ipAddress.length; index += 1) {
    hashValue = (hashValue * 31 + ipAddress.charCodeAt(index)) >>> 0;
  }
  return hashValue.toString(16).padStart(8, "0");
}

function maskIpAddress(ipAddress: string): string {
  if (!ipAddress || ipAddress === "unknown") {
    return "unknown";
  }
  if (ipAddress.includes(".")) {
    const parts = ipAddress.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
    }
  }
  if (ipAddress.includes(":")) {
    const parts = ipAddress.split(":");
    return `${parts.slice(0, 3).join(":")}:xxxx`;
  }
  return ipAddress;
}

async function readAnalyticsDatabase(): Promise<AnalyticsDatabaseFile> {
  const database = await readJsonFile<AnalyticsDatabaseFile>(
    ANALYTICS_FILE_NAME,
    EMPTY_ANALYTICS,
  );
  return {
    pageViews: Array.isArray(database.pageViews) ? database.pageViews : [],
  };
}

async function writeAnalyticsDatabase(
  database: AnalyticsDatabaseFile,
): Promise<void> {
  await writeJsonFile(ANALYTICS_FILE_NAME, {
    pageViews: database.pageViews.slice(0, MAX_STORED_PAGE_VIEWS),
  });
}

/**
 * Append one page view. Best-effort; never throws to callers in middleware path.
 */
export async function recordPageView(input: {
  path: string;
  method?: string;
  ip?: string;
  country?: string;
  region?: string;
  city?: string;
  userAgent?: string;
  referer?: string;
}): Promise<void> {
  try {
    const rawIp = (input.ip ?? "unknown").trim() || "unknown";

    // Geo from edge headers (Vercel/Cloudflare) when present; otherwise resolve
    // it ourselves from the real IP with the offline GeoIP dataset. This is
    // what makes region/city work on a self-hosted (nginx) deployment.
    let country = (input.country ?? "").trim();
    let region = (input.region ?? "").trim();
    let city = (input.city ?? "").trim();
    if (!country) {
      const geo = lookupGeo(rawIp);
      if (geo) {
        country = geo.country;
        region = geo.region;
        city = geo.city;
      }
    }

    const database = await readAnalyticsDatabase();
    const record: PageViewRecord = {
      id: randomUUID(),
      path: input.path.slice(0, 500),
      method: (input.method ?? "GET").toUpperCase(),
      ip: maskIpAddress(rawIp),
      ipHash: hashIpAddress(rawIp),
      country: country.slice(0, 32) || "—",
      region: region.slice(0, 64) || "—",
      city: city.slice(0, 64) || "—",
      userAgent: (input.userAgent ?? "").slice(0, 300),
      referer: (input.referer ?? "").slice(0, 500),
      createdAt: new Date().toISOString(),
    };
    database.pageViews.unshift(record);
    await writeAnalyticsDatabase(database);
  } catch (error) {
    console.warn("[analytics] recordPageView failed", error);
  }
}

export type AnalyticsOverview = {
  totalPageViews: number;
  uniqueVisitorsApprox: number;
  pageViewsLast24Hours: number;
  pageViewsLast7Days: number;
  topPaths: Array<{ path: string; count: number }>;
  topCountries: Array<{ country: string; count: number }>;
  topCities: Array<{ label: string; count: number }>;
  recentPageViews: PageViewRecord[];
  dailyPageViews: Array<{ date: string; count: number }>;
  storageNote: string;
};

function countByKey(
  records: PageViewRecord[],
  keySelector: (record: PageViewRecord) => string,
  limit: number,
): Array<{ key: string; count: number }> {
  const counts = new Map<string, number>();
  for (const record of records) {
    const key = keySelector(record) || "—";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, limit);
}

export async function getAnalyticsOverview(options?: {
  recentLimit?: number;
}): Promise<AnalyticsOverview> {
  const database = await readAnalyticsDatabase();
  const pageViews = database.pageViews;
  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * oneDayMs;

  const pageViewsLast24Hours = pageViews.filter(
    (record) => now - new Date(record.createdAt).getTime() <= oneDayMs,
  ).length;
  const pageViewsLast7Days = pageViews.filter(
    (record) => now - new Date(record.createdAt).getTime() <= sevenDaysMs,
  ).length;

  const uniqueVisitorKeys = new Set(
    pageViews.map((record) => record.ipHash || record.ip),
  );

  const topPaths = countByKey(pageViews, (record) => record.path, 10).map(
    (item) => ({ path: item.key, count: item.count }),
  );
  const topCountries = countByKey(
    pageViews,
    (record) => record.country,
    10,
  ).map((item) => ({ country: item.key, count: item.count }));
  const topCities = countByKey(
    pageViews,
    (record) =>
      record.city !== "—"
        ? `${record.city}${record.country !== "—" ? `, ${record.country}` : ""}`
        : record.country,
    10,
  ).map((item) => ({ label: item.key, count: item.count }));

  const dailyMap = new Map<string, number>();
  for (let dayOffset = 6; dayOffset >= 0; dayOffset -= 1) {
    const day = new Date(now - dayOffset * oneDayMs);
    const key = day.toISOString().slice(0, 10);
    dailyMap.set(key, 0);
  }
  for (const record of pageViews) {
    const key = record.createdAt.slice(0, 10);
    if (dailyMap.has(key)) {
      dailyMap.set(key, (dailyMap.get(key) ?? 0) + 1);
    }
  }

  const isServerless = Boolean(process.env.VERCEL);
  return {
    totalPageViews: pageViews.length,
    uniqueVisitorsApprox: uniqueVisitorKeys.size,
    pageViewsLast24Hours,
    pageViewsLast7Days,
    topPaths,
    topCountries,
    topCities,
    recentPageViews: pageViews.slice(0, options?.recentLimit ?? 50),
    dailyPageViews: [...dailyMap.entries()].map(([date, count]) => ({
      date,
      count,
    })),
    storageNote: isServerless
      ? "Vercel 无持久盘：访问日志保存在实例 /tmp，冷启动/换实例后可能重置。正式环境请接 PostHog 或 Postgres。"
      : `本地文件：${path.join(getDataDirectoryPath(), ANALYTICS_FILE_NAME)}`,
  };
}

/** Ensure analytics file exists for local tooling (optional). */
export async function ensureAnalyticsFile(): Promise<void> {
  try {
    const directoryPath = getDataDirectoryPath();
    await fileSystem.mkdir(directoryPath, { recursive: true });
  } catch {
    // ignore
  }
}
