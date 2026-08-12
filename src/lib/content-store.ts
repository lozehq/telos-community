import { randomUUID } from "node:crypto";
import { readJsonFile, writeJsonFile } from "@/lib/json-store";
import { getRedis, isRedisConfigured } from "@/lib/redis";
import {
  COVER_GRADIENTS,
  type CommunityPostRecord,
  type CommunityWorkRecord,
  type PostCategory,
  type WorkCategory,
} from "@/lib/content-types";

type ContentDatabaseFile = {
  posts: CommunityPostRecord[];
  works: CommunityWorkRecord[];
};

const CONTENT_FILE_NAME = "content.json";
const CONTENT_REDIS_KEY = "telos:db:content";
const EMPTY_CONTENT_DATABASE: ContentDatabaseFile = {
  posts: [],
  works: [],
};

function normalizeContentDatabase(
  parsedDatabase: Partial<ContentDatabaseFile>,
): ContentDatabaseFile {
  return {
    posts: Array.isArray(parsedDatabase.posts) ? parsedDatabase.posts : [],
    works: Array.isArray(parsedDatabase.works) ? parsedDatabase.works : [],
  };
}

/**
 * Read the content database. Redis is the primary store when a durable backend
 * is configured (shared across Serverless instances); the JSON file is the
 * local-dev fallback and one-time migration source.
 */
async function readContentDatabase(): Promise<ContentDatabaseFile> {
  if (isRedisConfigured) {
    try {
      const stored =
        await getRedis().get<ContentDatabaseFile>(CONTENT_REDIS_KEY);
      if (stored && (Array.isArray(stored.posts) || Array.isArray(stored.works))) {
        return normalizeContentDatabase(stored);
      }
      // First boot with Redis but no data yet: migrate the JSON file if present.
      const legacy = await readJsonFile<Partial<ContentDatabaseFile>>(
        CONTENT_FILE_NAME,
        EMPTY_CONTENT_DATABASE,
      );
      const migrated = normalizeContentDatabase(legacy);
      if (migrated.posts.length > 0 || migrated.works.length > 0) {
        await getRedis().set(CONTENT_REDIS_KEY, migrated);
      }
      return migrated;
    } catch (error) {
      console.warn(
        "[content-store] Redis read failed, falling back to JSON",
        error,
      );
    }
  }
  const parsedDatabase = await readJsonFile<Partial<ContentDatabaseFile>>(
    CONTENT_FILE_NAME,
    EMPTY_CONTENT_DATABASE,
  );
  return normalizeContentDatabase(parsedDatabase);
}

/**
 * Persist the content database. Writes go to Redis when configured and always
 * mirror to the JSON file so local dev stays inspectable and a Redis outage
 * has a recent snapshot to fall back to.
 */
async function writeContentDatabase(
  database: ContentDatabaseFile,
): Promise<void> {
  if (isRedisConfigured) {
    try {
      await getRedis().set(CONTENT_REDIS_KEY, database);
    } catch (error) {
      console.warn(
        "[content-store] Redis write failed, JSON mirror only",
        error,
      );
    }
  }
  await writeJsonFile(CONTENT_FILE_NAME, database);
}

function pickCoverGradient(seedText: string): string {
  let hashValue = 0;
  for (let index = 0; index < seedText.length; index += 1) {
    hashValue = (hashValue + seedText.charCodeAt(index) * (index + 1)) % 997;
  }
  return COVER_GRADIENTS[hashValue % COVER_GRADIENTS.length];
}

export async function listPosts(options?: {
  category?: PostCategory | "全部";
  limit?: number;
}): Promise<CommunityPostRecord[]> {
  const database = await readContentDatabase();
  let posts = [...database.posts].sort(
    (leftPost, rightPost) =>
      new Date(rightPost.createdAt).getTime() -
      new Date(leftPost.createdAt).getTime(),
  );

  if (options?.category && options.category !== "全部") {
    posts = posts.filter((post) => post.category === options.category);
  }

  if (typeof options?.limit === "number" && options.limit > 0) {
    posts = posts.slice(0, options.limit);
  }

  return posts;
}

export async function createPost(input: {
  authorId: string;
  title: string;
  summary: string;
  category: PostCategory;
  tags: string[];
}): Promise<CommunityPostRecord> {
  const database = await readContentDatabase();
  const currentTimestamp = new Date().toISOString();
  const newPost: CommunityPostRecord = {
    id: randomUUID(),
    authorId: input.authorId,
    title: input.title.trim(),
    summary: input.summary.trim(),
    category: input.category,
    tags: input.tags,
    likes: 0,
    comments: 0,
    views: 0,
    createdAt: currentTimestamp,
    updatedAt: currentTimestamp,
  };

  database.posts.unshift(newPost);
  await writeContentDatabase(database);
  return newPost;
}

export async function countPosts(): Promise<number> {
  const database = await readContentDatabase();
  return database.posts.length;
}

export async function countPostsCreatedSince(
  sinceDate: Date,
): Promise<number> {
  const database = await readContentDatabase();
  const sinceTimestamp = sinceDate.getTime();
  return database.posts.filter(
    (post) => new Date(post.createdAt).getTime() >= sinceTimestamp,
  ).length;
}

export async function listWorks(options?: {
  limit?: number;
}): Promise<CommunityWorkRecord[]> {
  const database = await readContentDatabase();
  let works = [...database.works].sort(
    (leftWork, rightWork) =>
      new Date(rightWork.createdAt).getTime() -
      new Date(leftWork.createdAt).getTime(),
  );

  if (typeof options?.limit === "number" && options.limit > 0) {
    works = works.slice(0, options.limit);
  }

  return works;
}

export async function createWork(input: {
  authorId: string;
  title: string;
  description: string;
  category: WorkCategory;
  coverGradient?: string;
}): Promise<CommunityWorkRecord> {
  const database = await readContentDatabase();
  const currentTimestamp = new Date().toISOString();
  const newWork: CommunityWorkRecord = {
    id: randomUUID(),
    authorId: input.authorId,
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category,
    coverGradient:
      input.coverGradient?.trim() ||
      pickCoverGradient(`${input.title}-${input.category}-${currentTimestamp}`),
    likes: 0,
    createdAt: currentTimestamp,
    updatedAt: currentTimestamp,
  };

  database.works.unshift(newWork);
  await writeContentDatabase(database);
  return newWork;
}

export async function countWorks(): Promise<number> {
  const database = await readContentDatabase();
  return database.works.length;
}

export async function ensureSeedContent(seedAuthorId: string): Promise<void> {
  const database = await readContentDatabase();
  if (database.posts.length > 0 || database.works.length > 0) {
    return;
  }

  const baseTimestamp = Date.now();
  const seedPosts: CommunityPostRecord[] = [
    {
      id: randomUUID(),
      authorId: seedAuthorId,
      title: "Claude 与 GPT 在长文档总结上的实测对比",
      summary:
        "同样 40 页 PDF，从信息完整度、幻觉率和可执行建议三个维度做了对照。",
      category: "讨论",
      tags: ["模型对比", "评测", "长文本"],
      likes: 12,
      comments: 3,
      views: 86,
      createdAt: new Date(baseTimestamp - 2 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(baseTimestamp - 2 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: randomUUID(),
      authorId: seedAuthorId,
      title: "用 Agent 把竞品调研从 3 小时压到 20 分钟",
      summary:
        "拆了一次可复用的研究工作流：抓取、摘要、对比表生成和人工复核节点。",
      category: "教程",
      tags: ["Agent", "工作流", "效率"],
      likes: 9,
      comments: 2,
      views: 64,
      createdAt: new Date(baseTimestamp - 5 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(baseTimestamp - 5 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: randomUUID(),
      authorId: seedAuthorId,
      title: "本地部署 Whisper 时 CUDA OOM，有人遇到过吗？",
      summary:
        "12GB 显存，长音频切片后仍偶发爆显存。想请教 batch 和 VAD 参数怎么配更稳。",
      category: "提问",
      tags: ["部署", "Whisper", "排错"],
      likes: 4,
      comments: 1,
      views: 41,
      createdAt: new Date(baseTimestamp - 26 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(baseTimestamp - 26 * 60 * 60 * 1000).toISOString(),
    },
  ];

  const seedWorks: CommunityWorkRecord[] = [
    {
      id: randomUUID(),
      authorId: seedAuthorId,
      title: "品牌视觉系统生成实验",
      description: "从关键词到色板、版式与组件规范的一次完整生成流程。",
      category: "图像",
      coverGradient: COVER_GRADIENTS[0],
      likes: 18,
      createdAt: new Date(baseTimestamp - 30 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(baseTimestamp - 30 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: randomUUID(),
      authorId: seedAuthorId,
      title: "会议纪要自动分发 Agent",
      description: "输入会议纪要，输出优先级、负责人和截止时间。",
      category: "Agent",
      coverGradient: COVER_GRADIENTS[1],
      likes: 14,
      createdAt: new Date(baseTimestamp - 40 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(baseTimestamp - 40 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: randomUUID(),
      authorId: seedAuthorId,
      title: "可复用的长文改写提示词",
      description: "面向产品文档与周报的改写模板，强调结构与可执行性。",
      category: "提示词",
      coverGradient: COVER_GRADIENTS[2],
      likes: 11,
      createdAt: new Date(baseTimestamp - 50 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(baseTimestamp - 50 * 60 * 60 * 1000).toISOString(),
    },
  ];

  database.posts = seedPosts;
  database.works = seedWorks;
  await writeContentDatabase(database);
}

export type {
  CommunityPostRecord,
  CommunityWorkRecord,
  PostCategory,
  WorkCategory,
} from "@/lib/content-types";
export {
  COVER_GRADIENTS,
  POST_CATEGORIES,
  WORK_CATEGORIES,
} from "@/lib/content-types";
