"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WORK_CATEGORIES, type WorkCategory } from "@/lib/content-types";

type CreateWorkFormProps = {
  onCreated?: () => void;
};

export function CreateWorkForm({ onCreated }: CreateWorkFormProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<WorkCategory>("图像");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/works", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          category,
        }),
      });
      const responseData = (await response.json()) as {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        setErrorMessage(responseData.error ?? "发布失败");
        return;
      }

      setSuccessMessage(responseData.message ?? "作品发布成功");
      setTitle("");
      setDescription("");
      setCategory("图像");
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
      className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6"
    >
      <div>
        <h3 className="text-base font-semibold text-neutral-950">发布作品</h3>
        <p className="mt-1 text-sm text-neutral-500">
          记录你的图像、Agent、提示词或工作流成果。
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="work-title">作品标题</Label>
        <Input
          id="work-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="给作品起个名字"
          required
          minLength={2}
          maxLength={80}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="work-description">作品说明</Label>
        <textarea
          id="work-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="介绍做法、工具链、效果或可复用点"
          required
          minLength={10}
          maxLength={2000}
          rows={4}
          className="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="work-category">分类</Label>
        <select
          id="work-category"
          value={category}
          onChange={(event) => setCategory(event.target.value as WorkCategory)}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {WORK_CATEGORIES.map((categoryOption) => (
            <option key={categoryOption} value={categoryOption}>
              {categoryOption}
            </option>
          ))}
        </select>
      </div>

      {errorMessage ? (
        <p className="text-sm text-red-600">{errorMessage}</p>
      ) : null}
      {successMessage ? (
        <p className="text-sm text-emerald-600">{successMessage}</p>
      ) : null}

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "发布中…" : "发布作品"}
      </Button>
    </form>
  );
}
