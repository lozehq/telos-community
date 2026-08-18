import nodemailer, { type Transporter } from "nodemailer";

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
