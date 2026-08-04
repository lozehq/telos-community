export const POST_CATEGORIES = ["讨论", "作品", "教程", "提问"] as const;
export type PostCategory = (typeof POST_CATEGORIES)[number];

export const WORK_CATEGORIES = [
  "图像",
  "Agent",
  "提示词",
  "评测",
  "教程",
  "工作流",
] as const;
export type WorkCategory = (typeof WORK_CATEGORIES)[number];

export const COVER_GRADIENTS = [
  "from-amber-100 via-orange-50 to-rose-100",
  "from-sky-100 via-blue-50 to-indigo-100",
  "from-emerald-100 via-teal-50 to-cyan-100",
  "from-violet-100 via-fuchsia-50 to-pink-100",
  "from-stone-100 via-neutral-50 to-zinc-100",
  "from-rose-100 via-orange-50 to-amber-100",
  "from-lime-100 via-green-50 to-emerald-100",
  "from-cyan-100 via-sky-50 to-blue-100",
] as const;

export type CommunityPostRecord = {
  id: string;
  authorId: string;
  title: string;
  summary: string;
  category: PostCategory;
  tags: string[];
  likes: number;
  comments: number;
  views: number;
  createdAt: string;
  updatedAt: string;
};

export type CommunityWorkRecord = {
  id: string;
  authorId: string;
  title: string;
  description: string;
  category: WorkCategory;
  coverGradient: string;
  likes: number;
  createdAt: string;
  updatedAt: string;
};
