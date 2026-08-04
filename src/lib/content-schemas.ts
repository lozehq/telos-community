import { z } from "zod";
import {
  POST_CATEGORIES,
  WORK_CATEGORIES,
} from "@/lib/content-types";

function parseTagsInput(rawTags: unknown): string[] {
  if (Array.isArray(rawTags)) {
    return rawTags
      .map((tagValue) => String(tagValue).trim())
      .filter(Boolean);
  }

  if (typeof rawTags === "string") {
    return rawTags
      .split(/[,，、\s]+/)
      .map((tagValue) => tagValue.trim())
      .filter(Boolean);
  }

  return [];
}

export const createPostSchema = z.object({
  title: z
    .string()
    .trim()
    .min(4, "标题至少 4 个字符")
    .max(80, "标题最多 80 个字符"),
  summary: z
    .string()
    .trim()
    .min(10, "内容至少 10 个字符")
    .max(2000, "内容最多 2000 个字符"),
  category: z.enum(POST_CATEGORIES),
  tags: z.preprocess(
    parseTagsInput,
    z.array(z.string().trim().min(1).max(20)).max(8).default([]),
  ),
});

export const createWorkSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "作品标题至少 2 个字符")
    .max(80, "作品标题最多 80 个字符"),
  description: z
    .string()
    .trim()
    .min(10, "作品说明至少 10 个字符")
    .max(2000, "作品说明最多 2000 个字符"),
  category: z.enum(WORK_CATEGORIES),
});
