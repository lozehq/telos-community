import geoip from "geoip-lite";

/**
 * Offline GeoIP lookup for self-hosted deployments (no Vercel/Cloudflare geo
 * headers). Resolves a client IP to country/region/city using the bundled
 * MaxMind GeoLite2 dataset — fully local, no network, no API key.
 */

export type GeoLocation = {
  /** Human-readable country (Chinese name when known, else ISO code). */
  country: string;
  /** Region/state/province code from the dataset (may be empty). */
  region: string;
  /** City name from the dataset in English (may be empty). */
  city: string;
};

// ISO 3166-1 alpha-2 → Chinese country name for the common cases we expect.
// Anything not listed falls back to the raw code so it's still meaningful.
const COUNTRY_NAME_ZH: Record<string, string> = {
  CN: "中国",
  HK: "中国香港",
  MO: "中国澳门",
  TW: "中国台湾",
  US: "美国",
  JP: "日本",
  KR: "韩国",
  SG: "新加坡",
  GB: "英国",
  DE: "德国",
  FR: "法国",
  CA: "加拿大",
  AU: "澳大利亚",
  RU: "俄罗斯",
  IN: "印度",
  NL: "荷兰",
  ID: "印度尼西亚",
  MY: "马来西亚",
  TH: "泰国",
  VN: "越南",
  PH: "菲律宾",
  BR: "巴西",
  IT: "意大利",
  ES: "西班牙",
  SE: "瑞典",
  CH: "瑞士",
  TR: "土耳其",
  AE: "阿联酋",
  SA: "沙特阿拉伯",
  ZA: "南非",
  MX: "墨西哥",
  AR: "阿根廷",
  UA: "乌克兰",
  PL: "波兰",
  IE: "爱尔兰",
  IL: "以色列",
  NZ: "新西兰",
};

/** Country code → display name (Chinese when known). */
export function countryDisplayName(code: string): string {
  const upper = (code || "").toUpperCase();
  return COUNTRY_NAME_ZH[upper] || upper;
}

/**
 * True for IPs that can never be geolocated: loopback, private LAN ranges,
 * link-local, and the "unknown"/empty sentinels. These are our own server or
 * proxy hops, not real visitors.
 */
export function isLocalOrPrivateIp(ip: string): boolean {
  if (!ip) return true;
  const value = ip.trim().toLowerCase();
  if (value === "unknown" || value === "::1" || value === "localhost") {
    return true;
  }
  if (value.startsWith("127.") || value.startsWith("10.")) return true;
  if (value.startsWith("192.168.")) return true;
  // 172.16.0.0 – 172.31.255.255
  const match172 = value.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10)
  if (value.startsWith("fc") || value.startsWith("fd")) return true;
  if (value.startsWith("fe80")) return true;
  return false;
}

/**
 * Resolve an IP to a location, or null when it's local/private/unresolvable.
 * `country` is a display name (Chinese when known); region/city come straight
 * from the dataset. Never throws.
 */
export function lookupGeo(ip: string): GeoLocation | null {
  if (isLocalOrPrivateIp(ip)) return null;
  try {
    const result = geoip.lookup(ip.trim());
    if (!result || !result.country) return null;
    return {
      country: countryDisplayName(result.country),
      region: result.region || "",
      city: result.city || "",
    };
  } catch {
    return null;
  }
}
