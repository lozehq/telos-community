"use client";

import { Percent } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCredits, formatPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import type { UsageData } from "@/components/account/account-dashboard";

/**
 * 我的价格:账号倍率 + 常用模型的「平台价 → 我的实价」对照。
 * 让"倍率叠加"对终端用户完全透明:每一层都能看见、能算清。
 */
export function MyPricing({
  usage,
  loading,
}: {
  usage: UsageData | null;
  loading: boolean;
}) {
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">我的价格</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-28 w-full" />
        </CardContent>
      </Card>
    );
  }
  if (!usage) return null;

  // 倍率数值与"平台价 vs 实价"对照仅管理员可见;普通用户只看到自己的单价。
  const isAdmin = usage.isAdmin === true;
  const rate = usage.accountRate ?? 1;
  const pricing = usage.modelPricing ?? {};
  // 按 7 日消耗排序(成本最高的模型最值得知道实价)。
  const rows = usage.costByModel
    .filter((item) => pricing[item.model])
    .slice(0, 8);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">我的价格</CardTitle>
        <CardDescription>
          {isAdmin
            ? "实际扣费 = 平台单价 × 你的账号倍率(按 token 逐次结算)"
            : "你当前每个模型的实付单价(按 token 逐次结算)"}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 账号倍率(仅管理员可见) */}
        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-secondary/50 px-4 py-3">
            <span className="flex size-9 items-center justify-center rounded-full bg-brand/10 text-brand">
              <Percent className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                账号倍率{" "}
                <span
                  className={cn(
                    "tabular-nums",
                    rate < 1
                      ? "text-emerald-600"
                      : rate > 1
                        ? "text-destructive"
                        : "text-foreground",
                  )}
                >
                  ×{rate}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {rate < 1
                  ? `优惠价:每 $1 平台价实扣 $${rate}`
                  : rate > 1
                    ? `每 $1 平台价实扣 $${rate}`
                    : "标准价:按平台单价 1:1 扣费"}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground">
              模型广场卡片可展开「价格构成」查看逐层叠加
            </p>
          </div>
        ) : null}

        {/* 常用模型实价对照 */}
        {rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            近 7 日还没有调用,产生用量后这里会显示每个模型的实付单价
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">模型</th>
                  {isAdmin ? (
                    <th className="py-2 pr-3 font-medium">平台单价(入/出)</th>
                  ) : null}
                  <th className="py-2 pr-3 font-medium">
                    {isAdmin ? "我的实价(入/出)" : "单价(入/出)"}
                  </th>
                  <th className="py-2 text-right font-medium">7 日消耗</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const entry = pricing[item.model];
                  return (
                    <tr
                      key={item.model}
                      className="border-b border-border/50 last:border-0"
                    >
                      <td className="py-2 pr-3">
                        <p className="text-xs font-medium text-foreground">
                          {entry.label}
                        </p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {item.model}
                        </p>
                      </td>
                      {isAdmin ? (
                        <td className="py-2 pr-3 text-[11px] tabular-nums text-muted-foreground">
                          {formatPrice(entry.platform.inputPrice)} /{" "}
                          {formatPrice(entry.platform.outputPrice)}
                          {entry.platform.cachePrice ? (
                            <span className="text-muted-foreground/60">
                              {" "}
                              · 缓存 {formatPrice(entry.platform.cachePrice)}
                            </span>
                          ) : null}
                        </td>
                      ) : null}
                      <td className="py-2 pr-3 text-[11px] font-medium tabular-nums text-brand">
                        {formatPrice(entry.yours.inputPrice)} /{" "}
                        {formatPrice(entry.yours.outputPrice)}
                        {entry.yours.cachePrice ? (
                          <span className="text-brand/60">
                            {" "}
                            · 缓存 {formatPrice(entry.yours.cachePrice)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 text-right text-[11px] tabular-nums text-foreground">
                        {formatCredits(item.cost)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
