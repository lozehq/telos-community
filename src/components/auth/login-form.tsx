"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDeviceFingerprint, getDeviceFlags } from "@/lib/device-fp";

type LoginApiResponse = {
  error?: string;
  message?: string;
  user?: {
    isAdmin?: boolean;
  };
};

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      // Device fingerprint rides along as a header so the server can link
      // accounts sharing one device (anti multi-accounting; VPN-proof).
      // Environment flags expose scripted/automation logins.
      const deviceFp = await getDeviceFingerprint();
      const deviceFlags = getDeviceFlags();
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(deviceFp ? { "x-device-fp": deviceFp } : {}),
          ...(deviceFlags.length > 0
            ? { "x-device-flags": deviceFlags.join(",") }
            : {}),
        },
        credentials: "same-origin",
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });

      let responseData: LoginApiResponse = {};
      try {
        responseData = (await response.json()) as LoginApiResponse;
      } catch {
        if (!response.ok) {
          setErrorMessage(`登录失败（${response.status}）`);
          return;
        }
      }

      if (!response.ok) {
        setErrorMessage(responseData.error ?? `登录失败（${response.status}）`);
        return;
      }

      const searchParams = new URLSearchParams(window.location.search);
      const nextPath = searchParams.get("next");
      let destination = "/account";
      if (nextPath && nextPath.startsWith("/")) {
        destination = nextPath;
      } else if (responseData.user?.isAdmin) {
        destination = "/admin";
      }

      window.location.assign(destination);
    } catch (error) {
      console.error("login form failed", error);
      setErrorMessage(
        error instanceof TypeError
          ? "无法连接服务器，请确认本地服务已启动后重试"
          : "登录失败，请稍后重试",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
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
          placeholder="输入密码"
          required
          autoComplete="current-password"
        />
      </div>

      {errorMessage ? (
        <p className="text-sm text-red-600">{errorMessage}</p>
      ) : null}

      <Button
        type="submit"
        className="w-full bg-[#5B5CF0] text-white shadow-sm transition hover:bg-[#4a4bdf]"
        disabled={isSubmitting}
      >
        {isSubmitting ? "登录中…" : "登录"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        还没有账号？{" "}
        <Link
          href="/register"
          className="font-medium text-foreground underline"
        >
          成为创始成员
        </Link>
      </p>
    </form>
  );
}
