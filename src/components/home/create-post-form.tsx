"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { POST_CATEGORIES, type PostCategory } from "@/lib/content-types";

type CreatePostFormProps = {
  onCreated?: () => void;
};

export function CreatePostForm({ onCreated }: CreatePostFormProps) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [category, setCategory] = useState<PostCategory>("讨论");
  const [tagsInput, setTagsInput] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          summary,
          category,
          tags: tagsInput,
        }),
      });
      const responseData = (await response.json()) as {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        setErrorMessage(responseData.error ?? "发帖失败");
        return;
      }

      setSuccessMessage(responseData.message ?? "发帖成功");
      setTitle("");
      setSummary("");
      setTagsInput("");
      setCategory("讨论");
      onCreated?.();
    } catch {
      setErrorMessage("网络异常，请稍后重试");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-5 sm:p-6"
    >
      <div>
        <h3 className="text-base font-semibold text-neutral-950">发布动态</h3>
        <p className="mt-1 text-sm text-neutral-500">
          分享讨论、教程、提问或作品心得。
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="post-title">标题</Label>
        <Input
          id="post-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="一句话概括你的分享"
          required
          minLength={4}
          maxLength={80}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="post-summary">内容</Label>
        <textarea
          id="post-summary"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          placeholder="写清楚背景、做法、结果或问题"
          required
          minLength={10}
          maxLength={2000}
          rows={5}
          className="flex min-h-[120px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="post-category">分类</Label>
          <select
            id="post-category"
            value={category}
            onChange={(event) =>
              setCategory(event.target.value as PostCategory)
            }
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {POST_CATEGORIES.map((categoryOption) => (
              <option key={categoryOption} value={categoryOption}>
                {categoryOption}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="post-tags">标签</Label>
          <Input
            id="post-tags"
            value={tagsInput}
            onChange={(event) => setTagsInput(event.target.value)}
            placeholder="用逗号分隔，例如 Agent, 提示词"
            maxLength={120}
          />
        </div>
      </div>

      {errorMessage ? (
        <p className="text-sm text-red-600">{errorMessage}</p>
      ) : null}
      {successMessage ? (
        <p className="text-sm text-emerald-600">{successMessage}</p>
      ) : null}

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "发布中…" : "发布动态"}
      </Button>
    </form>
  );
}
