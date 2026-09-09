/**
 * One-off test: send a designed admin notification email using the production
 * template (sendAdminNotificationEmail). Loads SMTP config from .env.local.
 * Run via:
 *   npx esbuild scripts/send-admin-notice.ts --bundle --platform=node --format=cjs \
 *     --packages=external --alias:@=./src --outfile=node_modules/.cache/send-admin-notice.cjs
 *   TEST_MAIL_TO="admin@example.com" node node_modules/.cache/send-admin-notice.cjs
 */
import dotenv from "dotenv";
import { isEmailConfigured, sendAdminNotificationEmail } from "@/lib/email";

async function main() {
  dotenv.config({ path: ".env.local" });

  const to = process.env.TEST_MAIL_TO?.trim();
  if (!to) {
    throw new Error("TEST_MAIL_TO env var is required");
  }
  if (!isEmailConfigured()) {
    throw new Error("SMTP not configured (SMTP_HOST/USER/PASS missing in .env.local)");
  }

  const today = new Date().toLocaleDateString("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  console.log(`Sending admin notification email to ${to} ...`);
  await sendAdminNotificationEmail(to, {
    title: `运营日报 · ${today}`,
    eyebrow: "运营日报",
    summary:
      "以下是今日平台运营概览。整体运行平稳,各模型上游健康,暂无需要人工介入的告警。点击下方按钮进入后台查看完整数据。",
    stats: [
      { label: "累计注册用户", value: "591", hint: "较昨日 +8" },
      { label: "今日消耗额度", value: "2,054", hint: "credit" },
      { label: "API 调用", value: "3.5万", hint: "今日" },
      { label: "错误率", value: "0.6%", hint: "健康" },
    ],
    items: [
      {
        title: "上游模型全部在线",
        detail: "Claude / GPT 系列 13 个模型健康检查通过,平均首字延迟 1.2s。",
        tone: "success",
      },
      {
        title: "单账号高消耗提醒",
        detail: "IP 23.249.26.147 今日消耗 2,054 credit,建议关注是否异常。",
        tone: "warn",
      },
      {
        title: "兑换码库存偏低",
        detail: "剩余未使用兑换码 12 张,低于阈值 20,建议及时补充。",
        tone: "default",
      },
    ],
    cta: { label: "进入运营后台", url: "https://boyai.icu/admin" },
  });
  console.log("RESULT: SENT ok");
}

main().catch((error) => {
  console.error("RESULT: FAILED", error instanceof Error ? error.message : error);
  process.exit(1);
});
