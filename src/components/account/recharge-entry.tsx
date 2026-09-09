"use client";

import { useState } from "react";
import Image from "next/image";
import { QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

// 微信收款二维码:public/brand/wechat-recharge-qr.jpg
const WECHAT_RECHARGE_QR_SRC = "/brand/wechat-recharge-qr.jpg";

/**
 * 个人中心「充值」入口:点击弹出微信收款二维码。
 * 到账为手动流程(扫码支付 → 管理员核实 → 充入付费额度)。
 */
export function RechargeEntry() {
  const [open, setOpen] = useState(false);
  const [qrMissing, setQrMissing] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        // 每次重新打开都重试加载,补上二维码图片后无需刷新页面
        if (nextOpen) setQrMissing(false);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <QrCode />
          充值
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>微信扫码充值</DialogTitle>
          <DialogDescription>
            充值将计入「付费额度」,调用时优先扣减;到账额度以管理员核实为准。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4">
          <div className="w-80 max-w-full shrink-0 rounded-xl border border-border bg-background p-3">
            {qrMissing ? (
              <div className="flex aspect-[960/1418] w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-muted/50 px-4 text-center text-xs leading-5 text-muted-foreground">
                <QrCode className="size-8" />
                <span>
                  二维码图片尚未配置:请将微信收款码命名为
                  <span className="font-mono"> wechat-recharge-qr.jpg </span>
                  放入 <span className="font-mono">public/brand/</span>
                </span>
              </div>
            ) : (
              <Image
                src={WECHAT_RECHARGE_QR_SRC}
                alt="微信收款二维码"
                width={320}
                height={472}
                className="h-auto w-full rounded-lg"
                onError={() => setQrMissing(true)}
              />
            )}
          </div>

          <ol className="w-full space-y-1 text-sm text-muted-foreground">
            <li>1. 打开微信「扫一扫」,扫码完成支付</li>
            <li>2. 支付时请备注你的注册邮箱</li>
            <li>3. 管理员核实后,额度将充入你的账号</li>
          </ol>

          <p className="w-full rounded-lg bg-brand/10 px-3 py-2 text-xs leading-5 text-foreground">
            充值前可以先找我,免费测试 API、验证各模型效果,满意后再充值。
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
