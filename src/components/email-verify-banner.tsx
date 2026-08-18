"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MailWarning, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

/**
 * 老账号邮箱绑定横幅:已登录但 emailVerified=false 时固定在页面顶部展示,
 * 点击「立即绑定」弹窗 —— 验证码只发往账号登记邮箱,填码即完成绑定。
 */
export function EmailVerifyBanner({ email }: { email: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [codeSent, setCodeSent] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function sendCode() {
    setSending(true);
    try {
      const response = await fetch("/api/auth/bind-send-code", {
        method: "POST",
        credentials: "same-origin",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        toast.error(data.error ?? `发送失败（${response.status}）`);
        if (response.status === 429) setCooldown(60);
        return;
      }
      setCodeSent(true);
      setCooldown(60);
      toast.success(data.message ?? "验证码已发送，请查收邮件");
    } catch {
      toast.error("网络异常，请稍后重试");
    } finally {
      setSending(false);
    }
  }

  async function verify() {
    if (!/^\d{6}$/.test(code.trim())) {
      toast.error("请输入 6 位数字验证码");
      return;
    }
    setVerifying(true);
    try {
      const response = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        toast.error(data.error ?? `验证失败（${response.status}）`);
        return;
      }
      toast.success(data.message ?? "邮箱绑定成功");
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("网络异常，请稍后重试");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <>
      <div className="w-full border-b border-amber-200 bg-amber-50">
        <div className="mx-auto flex h-10 w-full max-w-6xl items-center justify-center gap-2 px-4 text-xs text-amber-800 sm:px-6">
          <MailWarning className="size-3.5 shrink-0" />
          <span className="truncate">
            你的账号邮箱尚未绑定，绑定后才能继续使用 API 密钥等完整功能
          </span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 font-semibold underline underline-offset-2 transition-colors hover:text-amber-900"
          >
            立即绑定
          </button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>绑定邮箱</DialogTitle>
            <DialogDescription>
              验证码将发送至你注册时使用的邮箱：
              <span className="font-medium text-foreground">{email}</span>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="flex gap-2">
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="6 位数字验证码"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                className="flex-1"
              />
              <Button
                type="button"
                variant="outline"
                onClick={sendCode}
                disabled={sending || cooldown > 0}
                className="shrink-0"
              >
                {sending ? (
                  <Loader2 className="animate-spin" />
                ) : cooldown > 0 ? (
                  `${cooldown}s 后重发`
                ) : codeSent ? (
                  "重新发送"
                ) : (
                  "发送验证码"
                )}
              </Button>
            </div>
            {codeSent ? (
              <p className="text-xs text-muted-foreground">
                验证码 10 分钟内有效。没收到请检查垃圾邮件箱。
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={verifying}
            >
              稍后
            </Button>
            <Button type="button" onClick={verify} disabled={verifying}>
              {verifying ? <Loader2 className="animate-spin" /> : null}
              完成绑定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
