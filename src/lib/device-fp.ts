"use client";

/**
 * Browser device fingerprint + environment signals for abuse prevention
 * (anti multi-accounting / anti bot-farming).
 *
 * Primary fingerprint: FingerprintJS open-source (`@fingerprintjs/fingerprintjs`,
 * MIT) — 30+ battle-tested signals (canvas, WebGL, fonts, audio, screen,
 * timezone, hardware…) with entropy weighting, stable across sessions and
 * VPN/IP rotation. A small hand-rolled hash is kept as a fallback when the
 * library can't run (very old browsers, blocked crypto).
 *
 * On top of the fingerprint we collect AUTOMATION/VM flags (webdriver,
 * headless markers, software GL…): 刷注册团伙通常用 Selenium/Puppeteer 批量
 * 操作,这些信号能把"脚本"和"真人浏览器"分开。
 *
 * 仅用于风控,不做任何追踪/广告用途。
 */

import FingerprintJS from "@fingerprintjs/fingerprintjs";

const STORAGE_KEY = "telos_device_fp";

/* ------------------------------------------------------------------------ */
/* 主指纹:FingerprintJS(失败时回退到手写信号)                                 */
/* ------------------------------------------------------------------------ */

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function canvasSignal(): string {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 40;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.textBaseline = "top";
    ctx.font = "14px 'Arial'";
    ctx.fillStyle = "#f60";
    ctx.fillRect(100, 5, 60, 18);
    ctx.fillStyle = "#069";
    ctx.fillText("telos·风控·fp", 2, 12);
    ctx.fillStyle = "rgba(102,204,0,0.7)";
    ctx.fillText("telos·风控·fp", 4, 14);
    return canvas.toDataURL();
  } catch {
    return "";
  }
}

/** GPU renderer string via WebGL debug info (strong hardware signal). */
function webglRenderer(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      (canvas.getContext("webgl") as WebGLRenderingContext | null) ??
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
    if (!gl) return "";
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    if (!debugInfo) return "";
    const renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
    return typeof renderer === "string" ? renderer : "";
  } catch {
    return "";
  }
}

/** Hand-rolled fallback fingerprint (used only if FingerprintJS fails). */
async function legacyFingerprint(): Promise<string> {
  const nav = window.navigator;
  const scr = window.screen;
  const signals = {
    ua: nav.userAgent,
    lang: nav.language,
    langs: nav.languages?.join(","),
    platform: nav.platform,
    cores: nav.hardwareConcurrency ?? 0,
    mem: (nav as Navigator & { deviceMemory?: number }).deviceMemory ?? 0,
    touch: nav.maxTouchPoints ?? 0,
    screen: `${scr.width}x${scr.height}x${scr.colorDepth}`,
    dpr: window.devicePixelRatio,
    tzOffset: new Date().getTimezoneOffset(),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
    canvas: canvasSignal(),
    webgl: webglRenderer(),
  };
  return sha256Hex(JSON.stringify(signals));
}

let fpPromise: Promise<string> | null = null;

/**
 * Stable device fingerprint (hex string). Empty string when the environment
 * can't produce one — callers treat it as "no fingerprint" and skip linking.
 */
export async function getDeviceFingerprint(): Promise<string> {
  if (typeof window === "undefined") return "";
  try {
    const cached = window.localStorage.getItem(STORAGE_KEY);
    if (cached && /^[a-f0-9]{32,64}$/.test(cached)) return cached;
  } catch {
    // storage blocked — continue without cache
  }
  if (!fpPromise) {
    fpPromise = (async () => {
      try {
        const agent = await FingerprintJS.load();
        const result = await agent.get();
        return result.visitorId;
      } catch {
        try {
          return await legacyFingerprint();
        } catch {
          return "";
        }
      }
    })();
  }
  const fp = await fpPromise;
  if (fp) {
    try {
      window.localStorage.setItem(STORAGE_KEY, fp);
    } catch {
      // private mode — fingerprint still works this session
    }
  }
  return fp;
}

/* ------------------------------------------------------------------------ */
/* 环境检测:自动化工具 / 无头浏览器 / 虚拟机                                   */
/* ------------------------------------------------------------------------ */

/**
 * Detect automation / headless / VM environment signals. These don't identify
 * a device, they identify a SCRIPT — registration farms drive browsers with
 * Selenium/Puppeteer/Playwright, and these markers separate bots from humans.
 *
 * Returns short flag strings, e.g. ["webdriver", "software-gl"].
 */
export function getDeviceFlags(): string[] {
  if (typeof window === "undefined") return [];
  const flags = new Set<string>();
  try {
    const nav = window.navigator;
    const w = window as unknown as Record<string, unknown>;

    // Explicit automation markers (strongest — near-zero false positives)
    if (nav.webdriver) flags.add("webdriver");
    if (
      w.__webdriver_evaluate ||
      w.__driver_evaluate ||
      w.domAutomation ||
      w.domAutomationController ||
      w.__selenium_unwrapped ||
      w._WEBDRIVER_ELEM_CACHE
    ) {
      flags.add("webdriver");
    }
    if (w._phantom || w.callPhantom || w.__nightmare) flags.add("phantom");
    if (w._selenium || w._Selenium_IDE_Recorder) flags.add("selenium");

    // Headless / spoofing heuristics (weaker — only used as corroboration)
    if (/HeadlessChrome|Headless/i.test(nav.userAgent)) flags.add("headless-ua");
    if (/Chrome\//i.test(nav.userAgent) && !w.chrome) flags.add("no-chrome-obj");
    if (nav.plugins && nav.plugins.length === 0 && /Chrome\//i.test(nav.userAgent)) {
      flags.add("no-plugins");
    }
    if (!nav.languages || nav.languages.length === 0) flags.add("no-languages");
    if (window.screen.width === 0 || window.screen.height === 0) {
      flags.add("zero-screen");
    }

    // Software GL renderer = typical of VMs and headless environments
    const renderer = webglRenderer().toLowerCase();
    if (
      renderer.includes("swiftshader") ||
      renderer.includes("llvmpipe") ||
      renderer.includes("software")
    ) {
      flags.add("software-gl");
    }
  } catch {
    // ignore — flags are best-effort
  }
  return [...flags];
}

/** Flags that prove scripted automation (registration is rejected on these). */
export const AUTOMATION_FLAGS = new Set(["webdriver", "phantom", "selenium"]);
