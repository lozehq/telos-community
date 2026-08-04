import type { AiBrandId } from "@/data/ai-map-logos";

export type AiLogoAsset = {
  src: string;
  title: string;
  hex: string;
  preferLightShell?: boolean;
  /** 品牌 logo 为白色/浅色时，用深色圆底衬托（如 Kimi） */
  darkShell?: boolean;
};

/**
 * 大模型品牌本地 logo（/public/brand/ai-logos）
 * 主要来自 @lobehub/icons-static-svg
 */
export const aiLogoAssets: Record<AiBrandId, AiLogoAsset> = {
  // US
  openai: {
    src: "/brand/ai-logos/openai.svg",
    title: "OpenAI",
    hex: "10A37F",
    preferLightShell: true,
  },
  anthropic: {
    src: "/brand/ai-logos/anthropic.svg",
    title: "Anthropic",
    hex: "D4A27F",
    preferLightShell: true,
  },
  google: {
    src: "/brand/ai-logos/google.svg",
    title: "Google Gemini",
    hex: "8E75B2",
  },
  meta: {
    src: "/brand/ai-logos/meta.svg",
    title: "Meta Llama",
    hex: "0668E1",
  },
  xai: {
    src: "/brand/ai-logos/xai.svg",
    title: "xAI Grok",
    hex: "000000",
    preferLightShell: true,
  },
  nvidia: {
    src: "/brand/ai-logos/nvidia.svg",
    title: "NVIDIA",
    hex: "76B900",
  },
  // China
  deepseek: {
    src: "/brand/ai-logos/deepseek.svg",
    title: "DeepSeek",
    hex: "4D6BFE",
  },
  baidu: {
    src: "/brand/ai-logos/baidu.svg",
    title: "百度文心",
    hex: "2932E1",
  },
  alibaba: {
    src: "/brand/ai-logos/alibaba.svg",
    title: "通义千问",
    hex: "615CED",
  },
  bytedance: {
    src: "/brand/ai-logos/bytedance.svg",
    title: "豆包 Seed",
    hex: "3C8CFF",
  },
  moonshot: {
    src: "/brand/ai-logos/moonshot.svg",
    title: "Kimi",
    hex: "1A1A2E",
    darkShell: true,
  },
  zhipu: {
    src: "/brand/ai-logos/zhipu.svg",
    title: "智谱 GLM",
    hex: "0F62FE",
  },
  minimax: {
    src: "/brand/ai-logos/minimax.svg",
    title: "MiniMax",
    hex: "F0C14A",
  },
  stepfun: {
    src: "/brand/ai-logos/stepfun.svg",
    title: "阶跃星辰",
    hex: "0057FF",
  },
  yi: {
    src: "/brand/ai-logos/yi.svg",
    title: "零一万物",
    hex: "0033FF",
  },
  baichuan: {
    src: "/brand/ai-logos/baichuan.svg",
    title: "百川智能",
    hex: "FF6A00",
  },
  tencent: {
    src: "/brand/ai-logos/tencent.svg",
    title: "腾讯混元",
    hex: "0052D9",
  },
  iflytek: {
    src: "/brand/ai-logos/iflytek.svg",
    title: "讯飞星火",
    hex: "1E88E5",
  },
  huawei: {
    src: "/brand/ai-logos/huawei.svg",
    title: "华为盘古",
    hex: "CF0A2C",
  },
  internlm: {
    src: "/brand/ai-logos/internlm.svg",
    title: "书生·浦语",
    hex: "1B64F2",
  },
  // Other
  mistral: {
    src: "/brand/ai-logos/mistral.svg",
    title: "Mistral",
    hex: "FA520F",
  },
  stability: {
    src: "/brand/ai-logos/stability.svg",
    title: "Stability AI",
    hex: "9B5DE5",
  },
  cohere: {
    src: "/brand/ai-logos/cohere.svg",
    title: "Cohere",
    hex: "39594D",
  },
  deepmind: {
    src: "/brand/ai-logos/deepmind.svg",
    title: "DeepMind",
    hex: "4285F4",
  },
  ai21: {
    src: "/brand/ai-logos/ai21.svg",
    title: "AI21",
    hex: "111827",
    preferLightShell: true,
  },
  naver: {
    src: "/brand/ai-logos/naver.svg",
    title: "Naver HyperCLOVA",
    hex: "03C75A",
  },
  g42: {
    src: "/brand/ai-logos/g42.svg",
    title: "G42 Falcon",
    hex: "0B1F3A",
  },
  sakana: {
    src: "/brand/ai-logos/sakana.svg",
    title: "Sakana AI",
    hex: "0EA5E9",
  },
};
