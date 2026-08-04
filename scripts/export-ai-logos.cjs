const fs = require("fs");
const path = require("path");

const sourceDir = path.join(
  "node_modules",
  "@lobehub",
  "icons-static-svg",
  "icons",
);
const outDir = path.join("public", "brand", "ai-logos");
fs.mkdirSync(outDir, { recursive: true });

/** 仅大模型 / 基础模型品牌 */
const brandFileMap = {
  // US model labs
  openai: "openai.svg",
  anthropic: "claude-color.svg", // 用 Claude 橙色星芒（比 Anthropic 字标更好认）
  google: "gemini-color.svg",
  meta: "meta-color.svg",
  xai: "xai.svg",
  nvidia: "nvidia-color.svg",
  // China model labs (use the MODEL logo, not the parent company logo)
  deepseek: "deepseek-color.svg",
  baidu: "wenxin-color.svg", // 文心 ERNIE, not the Baidu paw
  alibaba: "qwen-color.svg",
  bytedance: "doubao-color.svg",
  moonshot: "kimi-color.svg", // 白色标，前端用深色底衬托
  zhipu: "zhipu-color.svg", // 智谱蓝色标（ChatGLM 大象为旧标）
  minimax: "minimax-color.svg",
  stepfun: "stepfun-color.svg",
  yi: "yi-color.svg",
  baichuan: "baichuan-color.svg",
  tencent: "hunyuan-color.svg",
  iflytek: "spark-color.svg",
  huawei: "huawei-color.svg",
  internlm: "internlm-color.svg",
  // Other regions
  mistral: "mistral-color.svg",
  stability: "stability-color.svg",
  cohere: "cohere-color.svg",
  deepmind: "deepmind-color.svg",
  ai21: "ai21.svg",
  naver: null,
  g42: null,
  sakana: null,
};

const brandColors = {
  openai: "10A37F",
  anthropic: "D4A27F",
  google: "8E75B2",
  meta: "0668E1",
  xai: "000000",
  nvidia: "76B900",
  deepseek: "4D6BFE",
  baidu: "2932E1",
  alibaba: "615CED",
  bytedance: "3C8CFF",
  moonshot: "1A1A2E",
  zhipu: "0F62FE",
  minimax: "F0C14A",
  stepfun: "0057FF",
  yi: "0033FF",
  baichuan: "FF6A00",
  tencent: "0052D9",
  iflytek: "1E88E5",
  huawei: "CF0A2C",
  internlm: "1B64F2",
  mistral: "FA520F",
  stability: "9B5DE5",
  cohere: "39594D",
  deepmind: "4285F4",
  ai21: "111827",
  naver: "03C75A",
  g42: "0B1F3A",
  sakana: "0EA5E9",
};

const brandTitles = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  meta: "Meta Llama",
  xai: "xAI Grok",
  nvidia: "NVIDIA",
  deepseek: "DeepSeek",
  baidu: "百度文心",
  alibaba: "通义千问",
  bytedance: "豆包 Seed",
  moonshot: "Kimi",
  zhipu: "智谱 GLM",
  minimax: "MiniMax",
  stepfun: "阶跃星辰",
  yi: "零一万物",
  baichuan: "百川智能",
  tencent: "腾讯混元",
  iflytek: "讯飞星火",
  huawei: "华为盘古",
  internlm: "书生·浦语",
  mistral: "Mistral",
  stability: "Stability AI",
  cohere: "Cohere",
  deepmind: "DeepMind",
  ai21: "AI21",
  naver: "Naver",
  g42: "G42 Falcon",
  sakana: "Sakana AI",
};

const meta = {};

for (const [brandId, fileName] of Object.entries(brandFileMap)) {
  if (!fileName) {
    continue;
  }
  const candidates = [fileName];
  if (fileName.includes("-color")) {
    candidates.push(fileName.replace("-color", ""));
  }

  let copied = false;
  for (const candidate of candidates) {
    const sourcePath = path.join(sourceDir, candidate);
    if (!fs.existsSync(sourcePath)) {
      continue;
    }
    const svg = fs.readFileSync(sourcePath, "utf8");
    fs.writeFileSync(path.join(outDir, `${brandId}.svg`), svg, "utf8");
    meta[brandId] = {
      id: brandId,
      title: brandTitles[brandId] || brandId,
      hex: brandColors[brandId] || "171717",
      path: `/brand/ai-logos/${brandId}.svg`,
      source: "lobehub-icons",
      fileName: candidate,
    };
    console.log("OK", brandId, candidate);
    copied = true;
    break;
  }
  if (!copied) {
    console.log("MISSING", brandId, fileName);
  }
}

const fallbacks = {
  naver: {
    title: "Naver",
    hex: "03C75A",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#03C75A"><path d="M16.273 12.845L7.376 0H0v24h7.727V11.155L16.624 24H24V0h-7.727v12.845z"/></svg>\n`,
  },
  g42: {
    title: "G42 Falcon",
    hex: "0B1F3A",
    // 猎鹰剪影，深蓝，白底可见
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#0B1F3A"><path d="M12 2c.6 1.7.4 3.1-.6 4.2 1.9.2 3.4 1 4.6 2.4-.7-.2-1.4-.2-2 .1 1.7.8 2.9 2.1 3.6 3.9-.8-.6-1.6-.9-2.5-1 1.2 1.2 1.9 2.7 2 4.6-1.4-1.6-3-2.5-4.9-2.7l-2.6 6.5-1-6.6c-2.2.1-4 .9-5.6 2.5.4-2 1.4-3.6 3-4.7-1 .1-1.9.4-2.7 1 .9-1.8 2.3-3.1 4.1-3.8-.7-.2-1.3-.2-2 0 1.2-1.3 2.7-2 4.5-2.2C10.4 5.2 10.4 3.6 12 2z"/></svg>\n`,
  },
  sakana: {
    title: "Sakana AI",
    hex: "0EA5E9",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#0EA5E9"><path d="M2 12c5-7 10-9 14.5-9 3 0 5.2 1.4 6.5 3.5-1.4 2.2-3.6 3.5-6.5 3.5-1.5 0-2.9-.3-4.2-.7 1.7 1.6 2.9 3.8 2.9 6.2 0 2.2-1.8 4-4 4s-4-1.8-4-4c0-1.5.7-2.9 1.8-3.8C6.8 12.3 4.3 12.2 2 12z"/></svg>\n`,
  },
};

for (const [brandId, fallback] of Object.entries(fallbacks)) {
  if (meta[brandId]) continue;
  fs.writeFileSync(path.join(outDir, `${brandId}.svg`), fallback.svg, "utf8");
  meta[brandId] = {
    id: brandId,
    title: fallback.title,
    hex: fallback.hex,
    path: `/brand/ai-logos/${brandId}.svg`,
    source: "fallback",
  };
  console.log("OK", brandId, "(fallback)");
}

// Remove leftover non-model brand files from previous exports
const keepIds = new Set(Object.keys(meta));
for (const fileName of fs.readdirSync(outDir)) {
  if (!fileName.endsWith(".svg")) continue;
  const brandId = fileName.replace(/\.svg$/, "");
  if (!keepIds.has(brandId)) {
    fs.unlinkSync(path.join(outDir, fileName));
    console.log("REMOVED", fileName);
  }
}

fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(meta, null, 2),
  "utf8",
);

console.log("total model brands", Object.keys(meta).length);
console.log(
  fs
    .readdirSync(outDir)
    .filter((name) => name.endsWith(".svg"))
    .join(", "),
);
