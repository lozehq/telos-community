"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RegisterApiResponse = {
  error?: string;
  message?: string;
  user?: {
    id: string;
    email: string;
    isAdmin?: boolean;
  };
};

export function RegisterForm() {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          password,
        }),
      });

      let responseData: RegisterApiResponse = {};
      try {
        responseData = (await response.json()) as RegisterApiResponse;
      } catch {
        if (!response.ok) {
          setErrorMessage(`注册失败（${response.status}）`);
          return;
        }
      }

      if (!response.ok) {
        if (response.status === 409) {
          setErrorMessage(responseData.error ?? "该邮箱已注册，请直接登录");
          return;
        }
        setErrorMessage(responseData.error ?? `注册失败（${response.status}）`);
        return;
      }

      setSuccessMessage(responseData.message ?? "注册成功，正在跳转…");
      window.location.assign("/account");
    } catch (error) {
      console.error("register form failed", error);
      setErrorMessage(
        error instanceof TypeError
          ? "无法连接服务器，请确认本地服务已启动后重试"
          : "注册失败，请稍后重试",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="displayName">昵称</Label>
        <Input
          id="displayName"
          name="displayName"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          placeholder="怎么称呼你"
          required
          minLength={2}
          maxLength={32}
          autoComplete="nickname"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">邮箱</Label>
        <Input
          id="email"
          name="email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          required
          autoComplete="email"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">密码</Label>
        <Input
          id="password"
          name="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="至少 6 位"
          required
          minLength={6}
          autoComplete="new-password"
        />
      </div>

      <div className="rounded-lg border border-violet-100 bg-violet-50 px-3 py-2 text-sm text-violet-800">
        当前处于早期开放期：现在注册将按注册顺序获得
        <span className="font-semibold">「第 N 位创始成员」</span>
        身份标识。
      </div>

      {errorMessage ? (
        <div className="space-y-1">
          <p className="text-sm text-red-600">{errorMessage}</p>
          {errorMessage.includes("已注册") ? (
            <p className="text-sm text-neutral-500">
              <Link
                href="/login"
                className="font-medium text-neutral-900 underline"
              >
                去登录
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}
      {successMessage ? (
        <p className="text-sm text-emerald-600">{successMessage}</p>
      ) : null}

      <Button
        type="submit"
        className="w-full bg-[#5B5CF0] text-white shadow-sm transition hover:bg-[#4a4bdf]"
        disabled={isSubmitting}
      >
        {isSubmitting ? "注册中…" : "成为创始成员"}
      </Button>

      <p className="text-center text-sm text-neutral-500">
        已有账号？{" "}
        <Link href="/login" className="font-medium text-neutral-900 underline">
          去登录
        </Link>
      </p>
    </form>
  );
}
