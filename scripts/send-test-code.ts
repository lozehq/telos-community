/**
 * One-off test: send a real registration verification-code email using the
 * production email template (sendVerificationCodeEmail). Loads SMTP config from
 * .env.local. Run via:
 *   npx esbuild scripts/send-test-code.ts --bundle --platform=node --format=cjs \
 *     --packages=external --outfile=node_modules/.cache/send-test-code.cjs
 *   TEST_MAIL_TO="you@example.com" node node_modules/.cache/send-test-code.cjs
 */
import dotenv from "dotenv";
import { isEmailConfigured, sendVerificationCodeEmail } from "@/lib/email";

async function main() {
  dotenv.config({ path: ".env.local" });

  const to = process.env.TEST_MAIL_TO?.trim();
  if (!to) {
    throw new Error("TEST_MAIL_TO env var is required");
  }
  if (!isEmailConfigured()) {
    throw new Error("SMTP not configured (SMTP_HOST/USER/PASS missing in .env.local)");
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  console.log(`Sending verification-code email to ${to} (code ${code}) ...`);
  await sendVerificationCodeEmail(to, code);
  console.log("RESULT: SENT ok");
}

main().catch((error) => {
  console.error("RESULT: FAILED", error instanceof Error ? error.message : error);
  process.exit(1);
});
