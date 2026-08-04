export type AiBrandId =
  // United States — foundation model labs
  | "openai"
  | "anthropic"
  | "google"
  | "meta"
  | "xai"
  | "nvidia"
  // China — foundation model labs
  | "deepseek"
  | "baidu"
  | "alibaba"
  | "bytedance"
  | "moonshot"
  | "zhipu"
  | "minimax"
  | "stepfun"
  | "yi"
  | "baichuan"
  | "tencent"
  | "iflytek"
  | "huawei"
  | "internlm"
  // Other regions — foundation model labs
  | "mistral"
  | "stability"
  | "cohere"
  | "deepmind"
  | "ai21"
  | "naver"
  | "g42"
  | "sakana";

export type AiLogoMarker = {
  id: string;
  brandId: AiBrandId;
  name: string;
  country: string;
  city: string;
  lat: number;
  lng: number;
};

/**
 * 全球「大模型 / 基础模型」品牌落点（不含应用产品、云托管、推理平台）。
 * 同城品牌在地图组件内会自动散开，无需手工大幅偏移坐标。
 */
export const aiLogoMarkers: AiLogoMarker[] = [
  // —— 美国：模型实验室（湾区略微错开，最终由布局算法再散开）——
  {
    id: "us-openai",
    brandId: "openai",
    name: "OpenAI · GPT",
    country: "美国",
    city: "San Francisco",
    lat: 37.7749,
    lng: -122.4194,
  },
  {
    id: "us-anthropic",
    brandId: "anthropic",
    name: "Anthropic · Claude",
    country: "美国",
    city: "San Francisco",
    lat: 37.7749,
    lng: -122.4194,
  },
  {
    id: "us-google",
    brandId: "google",
    name: "Google · Gemini",
    country: "美国",
    city: "Mountain View",
    lat: 37.3861,
    lng: -122.0839,
  },
  {
    id: "us-meta",
    brandId: "meta",
    name: "Meta · Llama",
    country: "美国",
    city: "Menlo Park",
    lat: 37.4529,
    lng: -122.1817,
  },
  {
    id: "us-xai",
    brandId: "xai",
    name: "xAI · Grok",
    country: "美国",
    city: "San Francisco",
    lat: 37.78,
    lng: -122.4,
  },
  {
    id: "us-nvidia",
    brandId: "nvidia",
    name: "NVIDIA · Nemotron",
    country: "美国",
    city: "Santa Clara",
    lat: 37.3541,
    lng: -121.9552,
  },

  // —— 中国：大模型品牌 ——
  {
    id: "cn-deepseek",
    brandId: "deepseek",
    name: "DeepSeek",
    country: "中国",
    city: "Hangzhou",
    lat: 30.2741,
    lng: 120.1551,
  },
  {
    id: "cn-alibaba",
    brandId: "alibaba",
    name: "通义千问 · Qwen",
    country: "中国",
    city: "Hangzhou",
    lat: 30.2741,
    lng: 120.1551,
  },
  {
    id: "cn-baidu",
    brandId: "baidu",
    name: "百度文心",
    country: "中国",
    city: "Beijing",
    lat: 39.9042,
    lng: 116.4074,
  },
  {
    id: "cn-bytedance",
    brandId: "bytedance",
    name: "豆包 · Seed",
    country: "中国",
    city: "Beijing",
    lat: 39.9042,
    lng: 116.4074,
  },
  {
    id: "cn-moonshot",
    brandId: "moonshot",
    name: "Kimi · Moonshot",
    country: "中国",
    city: "Beijing",
    lat: 39.9042,
    lng: 116.4074,
  },
  {
    id: "cn-zhipu",
    brandId: "zhipu",
    name: "智谱 · GLM",
    country: "中国",
    city: "Beijing",
    lat: 39.9042,
    lng: 116.4074,
  },
  {
    id: "cn-minimax",
    brandId: "minimax",
    name: "MiniMax",
    country: "中国",
    city: "Shanghai",
    lat: 31.2304,
    lng: 121.4737,
  },
  {
    id: "cn-stepfun",
    brandId: "stepfun",
    name: "阶跃星辰 · Step",
    country: "中国",
    city: "Shanghai",
    lat: 31.2304,
    lng: 121.4737,
  },
  {
    id: "cn-yi",
    brandId: "yi",
    name: "零一万物 · Yi",
    country: "中国",
    city: "Beijing",
    lat: 39.9042,
    lng: 116.4074,
  },
  {
    id: "cn-baichuan",
    brandId: "baichuan",
    name: "百川智能",
    country: "中国",
    city: "Beijing",
    lat: 39.9042,
    lng: 116.4074,
  },
  {
    id: "cn-tencent",
    brandId: "tencent",
    name: "腾讯混元",
    country: "中国",
    city: "Shenzhen",
    lat: 22.5431,
    lng: 114.0579,
  },
  {
    id: "cn-iflytek",
    brandId: "iflytek",
    name: "讯飞星火",
    country: "中国",
    city: "Hefei",
    lat: 31.8206,
    lng: 117.2272,
  },
  {
    id: "cn-huawei",
    brandId: "huawei",
    name: "华为盘古",
    country: "中国",
    city: "Shenzhen",
    lat: 22.5431,
    lng: 114.0579,
  },
  {
    id: "cn-internlm",
    brandId: "internlm",
    name: "书生·浦语 · InternLM",
    country: "中国",
    city: "Shanghai",
    lat: 31.2304,
    lng: 121.4737,
  },

  // —— 其他地区：模型实验室 ——
  {
    id: "fr-mistral",
    brandId: "mistral",
    name: "Mistral",
    country: "法国",
    city: "Paris",
    lat: 48.8566,
    lng: 2.3522,
  },
  {
    id: "uk-stability",
    brandId: "stability",
    name: "Stability AI",
    country: "英国",
    city: "London",
    lat: 51.5074,
    lng: -0.1278,
  },
  {
    id: "uk-deepmind",
    brandId: "deepmind",
    name: "Google DeepMind",
    country: "英国",
    city: "London",
    lat: 51.5074,
    lng: -0.1278,
  },
  {
    id: "ca-cohere",
    brandId: "cohere",
    name: "Cohere",
    country: "加拿大",
    city: "Toronto",
    lat: 43.6532,
    lng: -79.3832,
  },
  {
    id: "il-ai21",
    brandId: "ai21",
    name: "AI21 · Jamba",
    country: "以色列",
    city: "Tel Aviv",
    lat: 32.0853,
    lng: 34.7818,
  },
  {
    id: "kr-naver",
    brandId: "naver",
    name: "Naver · HyperCLOVA",
    country: "韩国",
    city: "Seoul",
    lat: 37.5665,
    lng: 126.978,
  },
  {
    id: "ae-g42",
    brandId: "g42",
    name: "G42 · Falcon",
    country: "阿联酋",
    city: "Abu Dhabi",
    lat: 24.4539,
    lng: 54.3773,
  },
  {
    id: "jp-sakana",
    brandId: "sakana",
    name: "Sakana AI",
    country: "日本",
    city: "Tokyo",
    lat: 35.6762,
    lng: 139.6503,
  },
];

/** 模型实验室之间的连接 */
export const aiLogoConnections: Array<{
  startId: string;
  endId: string;
}> = [
  // US model labs
  { startId: "us-openai", endId: "us-anthropic" },
  { startId: "us-openai", endId: "us-google" },
  { startId: "us-meta", endId: "us-xai" },
  { startId: "us-nvidia", endId: "us-openai" },
  // US ↔ China model labs
  { startId: "us-openai", endId: "cn-deepseek" },
  { startId: "us-anthropic", endId: "cn-moonshot" },
  { startId: "us-google", endId: "cn-alibaba" },
  { startId: "us-meta", endId: "cn-zhipu" },
  // China model labs
  { startId: "cn-deepseek", endId: "cn-alibaba" },
  { startId: "cn-baidu", endId: "cn-bytedance" },
  { startId: "cn-moonshot", endId: "cn-zhipu" },
  { startId: "cn-minimax", endId: "cn-stepfun" },
  { startId: "cn-tencent", endId: "cn-huawei" },
  { startId: "cn-baidu", endId: "cn-iflytek" },
  { startId: "cn-yi", endId: "cn-baichuan" },
  { startId: "cn-internlm", endId: "cn-minimax" },
  // Global model labs
  { startId: "us-openai", endId: "uk-deepmind" },
  { startId: "us-openai", endId: "fr-mistral" },
  { startId: "cn-deepseek", endId: "fr-mistral" },
  { startId: "cn-baidu", endId: "kr-naver" },
  { startId: "uk-stability", endId: "ae-g42" },
  { startId: "ca-cohere", endId: "us-openai" },
  { startId: "il-ai21", endId: "fr-mistral" },
  { startId: "jp-sakana", endId: "kr-naver" },
  { startId: "jp-sakana", endId: "cn-deepseek" },
];
