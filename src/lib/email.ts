import nodemailer, { type Transporter } from "nodemailer";
import type { WatchFinding } from "@/lib/agent/watch-config";

/**
 * Transactional email sender (register verification codes, etc.).
 *
 * Config via env (server .env):
 *   SMTP_HOST   e.g. smtp.qq.com / smtp.163.com / smtp.gmail.com
 *   SMTP_PORT   465 (SSL, default) or 587 (STARTTLS)
 *   SMTP_USER   full mailbox address
 *   SMTP_PASS   provider auth code / app password (NOT the login password)
 *   SMTP_FROM   optional; defaults to SMTP_USER. Display name is prepended.
 */

export function isEmailConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS,
  );
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (cachedTransporter) return cachedTransporter;
  const port = Number(process.env.SMTP_PORT ?? 465);
  cachedTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // 465 = implicit SSL; 587 = STARTTLS upgrade
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return cachedTransporter;
}

function fromAddress(): string {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || "";
  return `"Telos 社区" <${from}>`;
}

/** Send the 6-digit register verification code. Throws on SMTP failure. */
export async function sendVerificationCodeEmail(
  to: string,
  code: string,
): Promise<void> {
  const text = [
    `你的 Telos 注册验证码是:${code}`,
    "",
    "验证码 10 分钟内有效,请勿泄露给他人。",
    "如果这不是你的操作,请忽略本邮件。",
  ].join("\n");

  const html = `
<div style="max-width:480px;margin:0 auto;padding:32px 24px;font-family:-apple-system,'Segoe UI',sans-serif;background:#ffffff">
  <div style="font-size:18px;font-weight:700;color:#111827;margin-bottom:4px">Telos 社区</div>
  <div style="font-size:13px;color:#6b7280;margin-bottom:24px">注册验证码</div>
  <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#5B5CF0;background:#f5f5ff;border-radius:12px;padding:20px 0;text-align:center">${code}</div>
  <div style="font-size:13px;color:#6b7280;margin-top:24px;line-height:1.7">
    验证码 <strong>10 分钟</strong>内有效,请勿泄露给他人。<br/>
    如果这不是你的操作,请忽略本邮件。
  </div>
  <div style="border-top:1px solid #f0f0f0;margin-top:28px;padding-top:16px;font-size:11px;color:#9ca3af">
    此邮件由系统自动发送,请勿回复。
  </div>
</div>`.trim();

  await getTransporter().sendMail({
    from: fromAddress(),
    to,
    subject: `【Telos】注册验证码:${code}`,
    text,
    html,
  });
}

/**
 * 充值成功(付费额度到账)通知邮件。调用方以 best-effort 方式发送,
 * SMTP 失败不应影响兑换主流程。
 */
export async function sendRechargeSuccessEmail(
  to: string,
  info: { credits: number; code: string; balanceAfter: number; at: number },
): Promise<void> {
  const timeStr = new Date(info.at).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  const text = [
    `充值成功:本次到账 ${info.credits} 额度。`,
    `当前付费额度余额:${info.balanceAfter} 额度。`,
    `兑换码:${info.code}`,
    `时间:${timeStr}`,
    "",
    "感谢你的支持!可登录 boyai.icu 在「个人中心 → 付费额度」查看余额与用量。",
  ].join("\n");

  const html = `
<div style="max-width:480px;margin:0 auto;padding:32px 24px;font-family:-apple-system,'Segoe UI',sans-serif;background:#ffffff">
  <div style="font-size:18px;font-weight:700;color:#111827;margin-bottom:4px">Telos 社区</div>
  <div style="font-size:13px;color:#6b7280;margin-bottom:24px">充值成功</div>
  <div style="font-size:15px;color:#111827;line-height:1.9">
    本次到账 <strong style="color:#16a34a">${info.credits}</strong> 额度。<br/>
    当前付费额度余额:<strong>${info.balanceAfter}</strong> 额度。
  </div>
  <div style="font-size:13px;color:#6b7280;margin-top:16px;line-height:1.9">
    兑换码:${info.code}<br/>
    时间:${timeStr}
  </div>
  <div style="border-top:1px solid #f0f0f0;margin-top:28px;padding-top:16px;font-size:11px;color:#9ca3af">
    可登录 boyai.icu 在「个人中心 → 付费额度」查看余额与用量。此邮件由系统自动发送,请勿回复。
  </div>
</div>`.trim();

  await getTransporter().sendMail({
    from: fromAddress(),
    to,
    subject: `【Telos】充值成功:到账 ${info.credits} 额度`,
    text,
    html,
  });
}

/**
 * "该邮箱已有账号"提醒邮件。防枚举改造:send-code 对已注册邮箱不再返回
 * 409,而是发这封提醒;对外响应与发送验证码完全一致。
 */
export async function sendAlreadyRegisteredEmail(to: string): Promise<void> {
  const text = [
    "有人尝试用此邮箱在 Telos 社区注册新账号,但该邮箱已有账号。",
    "",
    "如果这是你本人的操作:无需重新注册,直接登录即可;忘记密码可通过登录页找回。",
    "如果这不是你的操作:请忽略本邮件,你的账号不会受任何影响。",
  ].join("\n");

  const html = `
<div style="max-width:480px;margin:0 auto;padding:32px 24px;font-family:-apple-system,'Segoe UI',sans-serif;background:#ffffff">
  <div style="font-size:18px;font-weight:700;color:#111827;margin-bottom:4px">Telos 社区</div>
  <div style="font-size:13px;color:#6b7280;margin-bottom:24px">账号提醒</div>
  <div style="font-size:14px;color:#111827;line-height:1.9">
    有人尝试用此邮箱注册新账号,但该邮箱<strong>已有账号</strong>。
  </div>
  <div style="font-size:13px;color:#6b7280;margin-top:16px;line-height:1.9">
    如果这是你本人:无需重新注册,直接登录即可;忘记密码可在登录页找回。<br/>
    如果这不是你的操作:请忽略本邮件,你的账号不会受任何影响。
  </div>
  <div style="border-top:1px solid #f0f0f0;margin-top:28px;padding-top:16px;font-size:11px;color:#9ca3af">
    此邮件由系统自动发送,请勿回复。
  </div>
</div>`.trim();

  await getTransporter().sendMail({
    from: fromAddress(),
    to,
    subject: "【Telos】该邮箱已有账号",
    text,
    html,
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * 后台监控快报(AI 助手定时检查命中规则时自动发送)。
 * digestText 为 LLM 生成的中文摘要(失败时为固定模板);findings 为命中明细。
 * 调用方以 best-effort 方式发送:单个收件人失败不应中断其余收件人。
 */
export async function sendAdminWatchEmail(
  to: string,
  info: { findings: WatchFinding[]; digestText: string; at: number },
): Promise<void> {
  const timeStr = new Date(info.at).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  const severityMeta: Record<
    WatchFinding["severity"],
    { label: string; color: string }
  > = {
    critical: { label: "严重", color: "#dc2626" },
    warn: { label: "警告", color: "#d97706" },
    info: { label: "提示", color: "#2563eb" },
  };

  const digestText = info.digestText.replace(/\*\*/g, "");
  const digestHtml = escapeHtml(digestText).replaceAll("\n", "<br/>");
  const subjectTitles = info.findings
    .map((finding) => finding.title)
    .join(";");

  const findingsHtml = info.findings
    .map((finding) => {
      const meta = severityMeta[finding.severity];
      return `<li style="margin-bottom:12px">
        <span style="color:${meta.color};font-weight:700">[${meta.label}]</span>
        <strong style="color:#111827">${escapeHtml(finding.title)}</strong><br/>
        <span style="color:#4b5563;font-size:12.5px;line-height:1.7">${escapeHtml(finding.detail)}</span>
      </li>`;
    })
    .join("");

  const text = [
    digestText,
    "",
    "—— 命中明细 ——",
    ...info.findings.map(
      (finding) =>
        `[${severityMeta[finding.severity].label}] ${finding.title}:${finding.detail}`,
    ),
    "",
    `检查时间:${timeStr}`,
    "此邮件由运营监控自动发送,请勿回复。可在后台 AI 助手的设置中调整监控规则。",
  ].join("\n");

  const html = `
<div style="max-width:520px;margin:0 auto;padding:32px 24px;font-family:-apple-system,'Segoe UI',sans-serif;background:#ffffff">
  <div style="font-size:18px;font-weight:700;color:#111827;margin-bottom:4px">Telos 社区 · 运营监控</div>
  <div style="font-size:13px;color:#6b7280;margin-bottom:20px">${timeStr} 自动检查</div>
  <div style="font-size:14px;color:#111827;line-height:1.8;margin-bottom:20px">${digestHtml}</div>
  <div style="font-size:12px;color:#6b7280;margin-bottom:8px">命中明细(${info.findings.length})</div>
  <ul style="margin:0;padding-left:18px;list-style:none">${findingsHtml}</ul>
  <div style="border-top:1px solid #f0f0f0;margin-top:28px;padding-top:16px;font-size:11px;color:#9ca3af">
    此邮件由运营监控自动发送,请勿回复。可在后台 AI 助手的设置中调整监控规则。
  </div>
</div>`.trim();

  await getTransporter().sendMail({
    from: fromAddress(),
    to,
    subject: `【Telos】运营快报:${subjectTitles}`.slice(0, 90),
    text,
    html,
  });
}

/* ------------------------------------------------------------------------ */
/* 管理员通知邮件(通用、设计感模板)                                        */
/* ------------------------------------------------------------------------ */

/** 一个高亮数据卡:大数字 + 说明,可选副提示(如环比)。 */
export type AdminNotificationStat = {
  label: string;
  value: string;
  hint?: string;
};

/** 一条通知条目,tone 控制左侧色条与底色。 */
export type AdminNotificationItem = {
  title: string;
  detail?: string;
  tone?: "default" | "success" | "warn" | "critical";
};

const NOTIFICATION_TONES: Record<
  NonNullable<AdminNotificationItem["tone"]>,
  { dot: string }
> = {
  default: { dot: "#c7c9d4" },
  success: { dot: "#16a34a" },
  warn: { dot: "#d97706" },
  critical: { dot: "#dc2626" },
};

/**
 * 通用管理员通知邮件:品牌渐变头部 + 数据卡片 + 分级条目 + 行动按钮。
 * 采用表格布局与内联样式,兼容 Outlook / QQ / 163 等邮件客户端。
 * 调用方可只传 title + summary,stats / items / cta 均为可选增强。
 */
export async function sendAdminNotificationEmail(
  to: string,
  info: {
    title: string;
    summary: string;
    eyebrow?: string;
    stats?: AdminNotificationStat[];
    items?: AdminNotificationItem[];
    cta?: { label: string; url: string };
    at?: number;
  },
): Promise<void> {
  const at = info.at ?? Date.now();
  const timeStr = new Date(at).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  const dateStr = new Date(at).toLocaleDateString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
  const year = new Date(at).getFullYear();
  const eyebrow = info.eyebrow ?? "管理员通知";
  const summaryHtml = escapeHtml(info.summary).replaceAll("\n", "<br/>");

  const statsHtml =
    info.stats && info.stats.length > 0
      ? `
      <tr><td style="font-size:0;line-height:0;padding:26px 40px 0"><div style="border-top:1px solid #eceef2;font-size:0;line-height:0">&nbsp;</div></td></tr>
      <tr><td style="padding:22px 40px 2px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
          ${info.stats
            .map((stat, index) => {
              const sep =
                index > 0
                  ? "padding-left:24px;border-left:1px solid #eceef2;"
                  : "";
              return `<td width="${Math.floor(100 / info.stats!.length)}%" valign="top" style="padding:6px 0 6px;${sep}">
              <div style="font-size:21px;font-weight:700;color:#111827;line-height:1.1;letter-spacing:-.02em">${escapeHtml(stat.value)}</div>
              <div style="font-size:12px;color:#6b7280;margin-top:7px;line-height:1.4">${escapeHtml(stat.label)}</div>
              ${stat.hint ? `<div style="font-size:11px;color:#9ca3af;margin-top:3px;line-height:1.4">${escapeHtml(stat.hint)}</div>` : ""}
            </td>`;
            })
            .join("")}
        </tr></table>
      </td></tr>`
      : "";

  const itemsHtml =
    info.items && info.items.length > 0
      ? `
      <tr><td style="font-size:0;line-height:0;padding:26px 40px 0"><div style="border-top:1px solid #eceef2;font-size:0;line-height:0">&nbsp;</div></td></tr>
      <tr><td style="padding:0 40px 6px">
        ${info.items
          .map((item) => {
            const tone = NOTIFICATION_TONES[item.tone ?? "default"];
            return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:16px"><tr>
            <td width="18" valign="top" style="padding:7px 9px 0 0;font-size:0;line-height:0"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:${tone.dot}"></span></td>
            <td valign="top">
              <div style="font-size:14px;font-weight:600;color:#111827;line-height:1.5">${escapeHtml(item.title)}</div>
              ${item.detail ? `<div style="font-size:13px;color:#6b7280;line-height:1.7;margin-top:4px">${escapeHtml(item.detail)}</div>` : ""}
            </td>
          </tr></table>`;
          })
          .join("")}
      </td></tr>`
      : "";

  const ctaHtml = info.cta
    ? `
      <tr><td style="font-size:0;line-height:0;padding:24px 40px 0"><div style="border-top:1px solid #eceef2;font-size:0;line-height:0">&nbsp;</div></td></tr>
      <tr><td align="center" style="padding:22px 40px 24px">
        <a href="${escapeHtml(info.cta.url)}" style="display:inline-block;padding:12px 32px;background-color:#5B5CF0;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:8px">${escapeHtml(info.cta.label)}</a>
      </td></tr>`
    : "";

  const html = `
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(info.summary).slice(0, 90)}</div>
<table role="presentation" width="100%" bgcolor="#f6f6f8" cellpadding="0" cellspacing="0" style="margin:0;padding:36px 12px;background-color:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif">
  <tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #eceef2;border-radius:14px">
      <tr><td style="height:3px;background-color:#5B5CF0;font-size:0;line-height:0">&nbsp;</td></tr>
      <tr><td style="padding:30px 40px 22px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
          <td style="white-space:nowrap">
            <span style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;background-color:#5B5CF0;color:#ffffff;border-radius:6px;font-size:12px;font-weight:700;vertical-align:middle">T</span>
            <span style="font-size:13px;font-weight:700;color:#111827;vertical-align:middle;margin-left:8px">Telos 社区</span>
          </td>
          <td align="right" style="font-size:12px;color:#9ca3af;white-space:nowrap">${escapeHtml(dateStr)}</td>
        </tr></table>
      </td></tr>
      <tr><td style="font-size:0;line-height:0;border-top:1px solid #eceef2">&nbsp;</td></tr>
      <tr><td style="padding:30px 40px 0">
        <div style="font-size:12px;font-weight:600;color:#5B5CF0;letter-spacing:.08em;margin-bottom:10px">${escapeHtml(eyebrow)}</div>
        <div style="font-size:23px;font-weight:700;color:#111827;line-height:1.35;letter-spacing:-.01em">${escapeHtml(info.title)}</div>
        <div style="font-size:15px;color:#4b5563;line-height:1.8;margin-top:14px">${summaryHtml}</div>
      </td></tr>
      ${statsHtml}
      ${itemsHtml}
      ${ctaHtml}
      <tr><td style="font-size:0;line-height:0;padding:24px 40px 0"><div style="border-top:1px solid #eceef2;font-size:0;line-height:0">&nbsp;</div></td></tr>
      <tr><td style="padding:0 40px 26px;font-size:12px;color:#9ca3af;line-height:1.8">
        由 Telos 运营系统自动发送 · ${timeStr}(北京时间)<br/>
        请勿直接回复本邮件
      </td></tr>
    </table>
    <div style="font-size:11px;color:#b3b7c0;margin-top:20px">&copy; ${year} Telos 社区 · boyai.icu</div>
  </td></tr>
</table>`.trim();

  const textLines = [
    `Telos 社区 · ${eyebrow}`,
    "",
    info.title,
    "",
    info.summary,
  ];
  if (info.stats && info.stats.length > 0) {
    textLines.push("", "—— 关键数据 ——");
    for (const stat of info.stats) {
      textLines.push(`${stat.label}:${stat.value}${stat.hint ? `(${stat.hint})` : ""}`);
    }
  }
  if (info.items && info.items.length > 0) {
    textLines.push("", "—— 明细 ——");
    for (const item of info.items) {
      textLines.push(`· ${item.title}${item.detail ? `:${item.detail}` : ""}`);
    }
  }
  if (info.cta) {
    textLines.push("", `${info.cta.label}:${info.cta.url}`);
  }
  textLines.push(
    "",
    `发送时间:${timeStr}(北京时间)`,
    "此邮件由 Telos 运营系统自动发送,请勿直接回复。",
  );

  await getTransporter().sendMail({
    from: fromAddress(),
    to,
    subject: `【Telos】${info.title}`.slice(0, 90),
    text: textLines.join("\n"),
    html,
  });
}
