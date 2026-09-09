"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Clock, Gift, Infinity as InfinityIcon, Loader2, Ticket } from "lucide-react";
import { formatCredits } from "@/lib/pricing";
import {
  describeRecord,
  formatCodeForDisplay,
  formatDurationSeconds,
  type RedemptionRecord,
} from "@/lib/redemption-defs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";

type GrantInfo = {
  id: string;
  amount: number;
  expiresAt: number | null;
  consumed: number;
  remaining: number;
};

type MineData = {
  records: RedemptionRecord[];
  grants: GrantInfo[];
  unlimitedUntil: number | null;
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function recordStatusLabel(record: RedemptionRecord, now: number): {
  text: string;
  variant: "success" | "secondary" | "danger";
} {
  if (record.status === "revoked") return { text: "已撤销", variant: "danger" };
  if (
    record.kind === "credits" &&
    record.creditExpiresAt &&
    record.creditExpiresAt <= now
  ) {
    return { text: "额度已过期", variant: "secondary" };
  }
  if (
    record.kind === "unlimited" &&
    record.unlimitedUntil &&
    record.unlimitedUntil <= now
  ) {
    return { text: "体验已结束", variant: "secondary" };
  }
  return { text: "生效中", variant: "success" };
}

/**
 * 个人中心「兑换码」面板:输入码兑换 + 我的额度包/无限体验状态 + 兑换记录。
 * 自己的数据自己拉(/api/redeem/mine),兑换成功后立刻刷新。
 */
export function RedeemPanel() {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState<MineData | null>(null);
  // 0 = 尚未拿到数据;首次 load 完成后才赋真实时间(渲染期不调 Date.now)。
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/redeem/mine", { cache: "no-store" });
      if (response.ok) {
        setData((await response.json()) as MineData);
        setNow(Date.now());
      }
    } catch {
      // 忽略瞬时失败,面板保留旧数据
    }
  }, []);

  useEffect(() => {
    // 包一层 async,保证 setState 只发生在 await 之后(lint-clean)。
    const run = async () => {
      await load();
    };
    void run();
    // 倒计时新鲜度:15s tick 一次即可(粒度到分钟)。
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  async function submit() {
    if (!code.trim() || submitting) return;
    setSubmitting(true);
    try {
      const response = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      const result = (await response.json()) as {
        summary?: string;
        message?: string;
        recharge?: boolean;
        error?: string;
      };
      if (response.ok) {
        toast.success(result.message ?? `兑换成功:${result.summary ?? "奖励已到账"}`);
        setCode("");
        await load();
      } else {
        toast.error(result.error ?? "兑换失败");
      }
    } catch {
      toast.error("网络异常,请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  const unlimitedActive =
    data?.unlimitedUntil !== null &&
    data?.unlimitedUntil !== undefined &&
    data.unlimitedUntil > now;
  const activeGrants = (data?.grants ?? []).filter((grant) => grant.remaining > 0);
  const records = data?.records ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-1.5">
            <Ticket className="size-4" /> 兑换码
          </span>
        </CardTitle>
        <CardDescription>
          输入兑换码领取额度、会员或无限额度体验。限时额度到期未用完会自动失效,先扣最快到期的。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 兑换输入 */}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="输入兑换码,如 TELOS-XXXX-XXXX-XXXX"
            className="h-9 max-w-sm font-mono"
            maxLength={40}
            autoComplete="off"
          />
          <Button type="submit" className="h-9" disabled={submitting || !code.trim()}>
            {submitting ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" />
            ) : (
              <Gift className="mr-1.5 size-4" />
            )}
            兑换
          </Button>
        </form>

        {/* 无限体验状态 */}
        {unlimitedActive && data?.unlimitedUntil ? (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <InfinityIcon className="size-4 shrink-0" />
            <span>
              无限额度体验中,截止{" "}
              {formatTime(data.unlimitedUntil)}(剩{" "}
              {formatDurationSeconds(
                Math.ceil((data.unlimitedUntil - now) / 1000),
              )}
              ),期间调用不扣额度
            </span>
          </div>
        ) : null}

        {/* 生效中的额度包 */}
        {activeGrants.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">我的活动额度包</p>
            <div className="flex flex-wrap gap-1.5">
              {activeGrants.map((grant) => (
                <span
                  key={grant.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/50 px-2.5 py-1 text-[11px] tabular-nums text-foreground"
                >
                  {grant.expiresAt ? (
                    <Clock className="size-3 text-muted-foreground" />
                  ) : null}
                  {formatCredits(grant.remaining)} / {formatCredits(grant.amount)}
                  <span className="text-muted-foreground">
                    {grant.expiresAt
                      ? grant.expiresAt > now
                        ? `· 剩 ${formatDurationSeconds(
                            Math.ceil((grant.expiresAt - now) / 1000),
                          )}`
                        : "· 已过期"
                      : "· 永久"}
                  </span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {/* 兑换记录 */}
        {records.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">兑换记录</p>
            <div className="divide-y divide-border rounded-lg border border-border">
              {records.slice(0, 10).map((record) => {
                const status = recordStatusLabel(record, now);
                return (
                  <div
                    key={record.id}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs text-foreground">
                        {describeRecord(record)}
                        <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                          {formatCodeForDisplay(record.code)}
                        </span>
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {formatTime(record.redeemedAt)}
                      </p>
                    </div>
                    <Badge variant={status.variant}>{status.text}</Badge>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
