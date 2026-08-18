"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDeviceFingerprint, getDeviceFlags } from "@/lib/device-fp";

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
  const [code, setCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [codeSentTo, setCodeSentTo] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function handleSendCode() {
    setErrorMessage("");
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage("请先输入有效邮箱，再获取验证码");
      return;
    }
    setIsSendingCode(true);
    try {
      const response = await fetch("/api/auth/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setErrorMessage(data.error ?? `发送失败（${response.status}）`);
        // 已注册 / 冷却中也算"已占用",不启动本地倒计时(冷却由服务端控制)。
        if (response.status === 429 && data.error?.includes("60 秒")) {
          setCooldown(60);
        }
        return;
      }
      setCodeSentTo(trimmedEmail);
      setCooldown(60);
      setSuccessMessage(data.message ?? "验证码已发送，请查收邮件");
    } catch {
      setErrorMessage("无法连接服务器，请稍后重试");
    } finally {
      setIsSendingCode(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    setIsSubmitting(true);

    try {
      // Device fingerprint lets the server link accounts registered from the
      // same device, even when the abuser rotates IPs over VPN. Environment
      // flags (webdriver/headless/VM) expose scripted registration farms.
      const deviceFp = await getDeviceFingerprint();
      const deviceFlags = getDeviceFlags();
      const response = await fetch("/api/auth/register", {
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
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          code: code.trim(),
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
        <Label htmlFor="code">邮箱验证码</Label>
        <div className="flex gap-2">
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="6 位数字"
            required
            maxLength={6}
            autoComplete="one-time-code"
            className="flex-1"
          />
          <Button
            type="button"
            variant="outline"
            onClick={handleSendCode}
            disabled={isSendingCode || cooldown > 0}
            className="shrink-0"
          >
            {isSendingCode
              ? "发送中…"
              : cooldown > 0
                ? `${cooldown}s 后重发`
                : codeSentTo
                  ? "重新发送"
                  : "获取验证码"}
          </Button>
        </div>
        {codeSentTo ? (
          <p className="text-xs text-muted-foreground">
            验证码已发送至 {codeSentTo}，10 分钟内有效。没收到请检查垃圾邮件。
          </p>
        ) : null}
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
            <p className="text-sm text-muted-foreground">
              <Link
                href="/login"
                className="font-medium text-foreground underline"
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

      <p className="text-center text-sm text-muted-foreground">
        已有账号？{" "}
        <Link href="/login" className="font-medium text-foreground underline">
          去登录
        </Link>
      </p>
    </form>
  );
}
