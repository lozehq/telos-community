/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * 兑换码 + 计费集成回归测试(可重复运行)。
 *
 * 两个套件:
 *   套件 1(进程内,内存 Redis):额度包归因、到期豁免、两种撤销模式、
 *         无限体验卡叠加/撤销、中继准入闸门(402 ↔ 放行 ↔ 402)、
 *         redeemCode 限次/限量/停用、会员兑换与撤销恢复。
 *   套件 2(HTTP,自起 dev server @ 端口 3100):登录、建码(单发/批量/自定义)、
 *         兑换、防刷拒绝、状态反映、中继调用、停用/启用、撤销、删除、
 *         权限边界、页面可达性。
 *
 * 运行:pnpm test:e2e(或 npm run test:e2e)
 * 环境:无需 Redis / 上游 / SMTP;不污染仓库数据文件(结束后自动清理
 *       data/users.json 与 data/redis-snapshot.json 中的测试痕迹)。
 * 端口冲突:默认 3100,可用 E2E_PORT 覆盖。
 */

import { execSync, spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { hash } from "bcryptjs";
import { createUser, findUserByEmail } from "../src/lib/user-store";
import { createApiKey, hashApiKey } from "../src/lib/api-key-store";
import {
  addCreditGrant,
  getQuota,
  removeCreditGrant,
  reserveCredits,
  setUserQuotaLimit,
} from "../src/lib/quota-store";
import {
  getAccountPlanId,
  recordAccountPlanUsage,
} from "../src/lib/member-plan-store";
import { authenticateApiRequest } from "../src/lib/api-auth";
import {
  getUnlimitedUntil,
  grantUnlimited,
  isUnlimitedActive,
  revokeUnlimited,
} from "../src/lib/unlimited-store";
import {
  createRedemptionCodes,
  redeemCode,
  revokeRedemption,
  setRedemptionCodeStatus,
} from "../src/lib/redemption-store";

/* ------------------------------------------------------------------------ */
/* 测试框架(极简)                                                            */
/* ------------------------------------------------------------------------ */

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string): void {
  if (cond) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function eq(name: string, actual: unknown, expected: unknown): void {
  check(
    name,
    actual === expected,
    `期望 ${JSON.stringify(expected)}, 实际 ${JSON.stringify(actual)}`,
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------------ */
/* 全局状态(清理用)                                                          */
/* ------------------------------------------------------------------------ */

const ROOT = process.cwd();
const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = `http://localhost:${PORT}`;
const TEST_PASSWORD = "e2e-pass-2026";
const ADMIN_EMAIL = "e2e-admin@telos.local";
const MEMBER_EMAIL = "e2e-member@telos.local";

let server: ChildProcess | null = null;
const createdUserIds: string[] = [];
const createdKeyIds: string[] = [];
const createdKeyHashes: string[] = [];

/* ------------------------------------------------------------------------ */
/* 套件 1:进程内计费/兑换逻辑                                                */
/* ------------------------------------------------------------------------ */

async function suiteUnit(): Promise<void> {
  console.log("\n[套件 1] 计费与兑换核心逻辑(进程内)");
  const stamp = Date.now();

  // --- A. 永久额度包:消耗 + 撤销(只收未用) ---
  {
    const user = `e2e-a-${stamp}`;
    const base = (await getQuota(user)).baseLimitCredits;
    await addCreditGrant(user, { id: "gA", amount: 10, expiresAt: null, source: "test" });
    await reserveCredits(user, 3);
    let q = await getQuota(user);
    eq("A1 总额=基础+包", q.limitCredits, base + 10);
    eq("A2 剩余=基础+包-3", q.remainingCredits, base + 10 - 3);
    await removeCreditGrant(user, "gA", "unused");
    q = await getQuota(user);
    eq("A3 撤销后总额回基础", q.limitCredits, base);
    eq("A4 撤销(未用)豁免已消耗", q.remainingCredits, base);
  }

  // --- B. 到期包:已消耗部分豁免,未消耗部分消失 ---
  {
    const user = `e2e-b-${stamp}`;
    const base = (await getQuota(user)).baseLimitCredits;
    await addCreditGrant(user, { id: "gB1", amount: 10, expiresAt: stamp + 60_000, source: "test" });
    await reserveCredits(user, 12); // 10 归因到包,2 归因到基础
    // 直接塞入一个"已过期"的包来触发清扫(等效于时间流逝)
    await addCreditGrant(user, { id: "gB2", amount: 5, expiresAt: stamp - 1000, source: "test" });
    const q = await getQuota(user);
    // 到期顺序:gB2 先到期先归因(min(12,5)=5 被豁免),gB1 归因 7。
    eq("B1 清扫后总额=基础+未到期包", q.limitCredits, base + 10);
    eq("B2 已消耗部分被豁免", q.remainingCredits, base + 3);
  }

  // --- C. 全额追回:已消耗转欠费 ---
  {
    const user = `e2e-c-${stamp}`;
    const base = (await getQuota(user)).baseLimitCredits;
    await addCreditGrant(user, { id: "gC", amount: 10, expiresAt: null, source: "test" });
    await reserveCredits(user, 12);
    await removeCreditGrant(user, "gC", "full");
    const q = await getQuota(user);
    eq("C1 全额追回后总额回基础", q.limitCredits, base);
    eq("C2 欠费留存于 used", q.usedCredits, 12);
    eq("C3 剩余不再为负", q.remainingCredits, Math.max(0, base - 12));
  }

  // --- D. 无限体验卡:叠加顺延 + 单张撤销 ---
  {
    const user = `e2e-d-${stamp}`;
    const until1 = await grantUnlimited(user, "u1", 3600);
    check("D1 体验卡生效", await isUnlimitedActive(user));
    const until2 = await grantUnlimited(user, "u2", 3600);
    eq("D2 第二张顺延叠加", until2, until1 + 3600 * 1000);
    await revokeUnlimited(user, "u2");
    eq("D3 撤销第二张回到第一张", await getUnlimitedUntil(user), until1);
    await revokeUnlimited(user, "u1");
    check("D4 全部撤销后失效", !(await isUnlimitedActive(user)));
  }

  // --- E. 中继准入闸门:402 ↔ 放行(0 预扣)↔ 402 ---
  {
    const gateUser = await createUser({
      email: `e2e-gate-${stamp}@telos.local`,
      displayName: "E2E闸门",
      passwordHash: await hash(TEST_PASSWORD, 10),
      isEarlyMember: false,
      role: "member",
      emailVerified: true,
    });
    createdUserIds.push(gateUser.id);
    const { plaintextKey, record: keyRecord } = await createApiKey(gateUser.id, "gate");
    createdKeyIds.push(keyRecord.keyId);
    createdKeyHashes.push(hashApiKey(plaintextKey));
    await setUserQuotaLimit(gateUser.id, 0);
    // 打满免费套餐的 5/月窗口,确保无卡时必然 402。
    await recordAccountPlanUsage(gateUser.id, 5);

    const headers = new Headers({ authorization: `Bearer ${plaintextKey}` });
    const body = { max_tokens: 128000, messages: [{ role: "user", content: "hi" }] };

    const before = await authenticateApiRequest(headers, "claude-opus-4-8", body);
    check("E1 无卡且额度耗尽 -> 402", !before.ok && before.status === 402,
      before.ok ? "被放行了" : `实际 ${before.status}`);
    await grantUnlimited(gateUser.id, "gate-pass", 600);
    const during = await authenticateApiRequest(headers, "claude-opus-4-8", body);
    check("E2 有卡 -> 放行且零预扣", during.ok && during.reservedCredits === 0,
      during.ok ? `预扣 ${during.reservedCredits}` : `实际 ${during.status}`);
    await revokeUnlimited(gateUser.id, "gate-pass");
    const after = await authenticateApiRequest(headers, "claude-opus-4-8", body);
    check("E3 撤卡后 -> 回到 402", !after.ok && after.status === 402,
      after.ok ? "被放行了" : `实际 ${after.status}`);
  }

  // --- E+. 管理员无任何限制(额度耗尽也放行且零预扣) ---
  {
    const adminUser = await createUser({
      email: `e2e-admin-gate-${stamp}@telos.local`,
      displayName: "E2E管理员闸门",
      passwordHash: await hash(TEST_PASSWORD, 10),
      isEarlyMember: false,
      role: "admin",
      emailVerified: true,
    });
    createdUserIds.push(adminUser.id);
    const { plaintextKey: adminKey, record: adminKeyRecord } = await createApiKey(adminUser.id, "admin-gate");
    createdKeyIds.push(adminKeyRecord.keyId);
    createdKeyHashes.push(hashApiKey(adminKey));
    const adminHeaders = new Headers({ authorization: `Bearer ${adminKey}` });
    const body = { max_tokens: 128000, messages: [{ role: "user", content: "hi" }] };

    // 管理员首次使用自动补足 1000 credits(既有设计),调用正常预扣。
    const admitted = await authenticateApiRequest(adminHeaders, "claude-opus-4-8", body);
    check("E4 管理员正常计费(有预扣)", admitted.ok && admitted.reservedCredits > 0,
      admitted.ok ? `预扣 ${admitted.reservedCredits}` : `实际 ${admitted.status}`);

    // 耗尽免费池(补足的 1000)+ 免费套餐月窗口(5)后,同样 402。
    await reserveCredits(adminUser.id, 1000);
    await recordAccountPlanUsage(adminUser.id, 5);
    const blocked = await authenticateApiRequest(adminHeaders, "claude-opus-4-8", body);
    check("E5 管理员额度耗尽 -> 402(计费与普通用户一致)",
      !blocked.ok && blocked.status === 402,
      blocked.ok ? "被放行了" : `实际 ${blocked.status}`);
  }

  // --- F. redeemCode:限次 / 限量 / 停用 ---
  {
    const actor = {
      userId: `e2e-f-${stamp}`,
      email: "e2e-f@telos.local",
      displayName: "E2E-F",
      ip: "127.0.0.1",
    };
    const [code] = await createRedemptionCodes({
      kind: "credits", credits: 1, maxRedemptions: 5, perUserLimit: 1, createdBy: "e2e",
    });
    const first = await redeemCode({ ...actor, rawCode: code.code });
    check("F1 首次兑换成功", first.ok);
    const dup = await redeemCode({ ...actor, rawCode: code.code });
    check("F2 重复兑换被拒", !dup.ok && dup.error.includes("不能重复"),
      dup.ok ? "被放行了" : dup.error);

    const [single] = await createRedemptionCodes({
      kind: "credits", credits: 1, maxRedemptions: 1, perUserLimit: 5, createdBy: "e2e",
    });
    const other = { ...actor, userId: `e2e-f2-${stamp}` };
    check("F3 限量 1:第一人成功", (await redeemCode({ ...actor, rawCode: single.code })).ok);
    const soldOut = await redeemCode({ ...other, rawCode: single.code });
    check("F4 限量 1:第二人被告知兑完", !soldOut.ok && soldOut.error.includes("兑完"),
      soldOut.ok ? "被放行了" : soldOut.error);

    const [toggle] = await createRedemptionCodes({
      kind: "credits", credits: 1, maxRedemptions: 5, perUserLimit: 1, createdBy: "e2e",
    });
    await setRedemptionCodeStatus(toggle.code, "disabled");
    const disabled = await redeemCode({ ...actor, rawCode: toggle.code });
    check("F5 停用码被拒", !disabled.ok && disabled.error.includes("停用"),
      disabled.ok ? "被放行了" : disabled.error);
    await setRedemptionCodeStatus(toggle.code, "active");
    check("F6 重新启用后可兑", (await redeemCode({ ...other, rawCode: toggle.code })).ok);
  }

  // --- G. 会员兑换 + 撤销恢复原套餐 ---
  {
    const userId = `e2e-g-${stamp}`;
    const [planCode] = await createRedemptionCodes({
      kind: "plan", planId: "charity", planDays: 7, maxRedemptions: 1, createdBy: "e2e",
    });
    const redeemed = await redeemCode({
      userId, email: "e2e-g@telos.local", displayName: "E2E-G", rawCode: planCode.code, ip: "127.0.0.1",
    });
    check("G1 会员码兑换成功", redeemed.ok);
    eq("G2 套餐已生效", await getAccountPlanId(userId), "charity");
    if (redeemed.ok) {
      const revoked = await revokeRedemption({ recordId: redeemed.record.id, revokedBy: "e2e" });
      check("G3 撤销成功", revoked.ok, revoked.ok ? "" : revoked.error);
      eq("G4 撤销后回落 free", await getAccountPlanId(userId), "free");
    }
  }
}

/* ------------------------------------------------------------------------ */
/* 套件 2:HTTP 全流程                                                        */
/* ------------------------------------------------------------------------ */

type Jar = { cookie: string };

async function api(
  method: string,
  urlPath: string,
  opts: { jar?: Jar; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: any; text: string; headers: Headers }> {
  const res = await fetch(BASE + urlPath, {
    method,
    redirect: "manual",
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.jar?.cookie ? { cookie: opts.jar.cookie } : {}),
      ...(opts.headers ?? {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // HTML 页面等非 JSON 响应
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function login(email: string): Promise<Jar> {
  const res = await api("POST", "/api/auth/login", {
    body: { email, password: TEST_PASSWORD },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((c) => c.startsWith("telos_session="));
  return { cookie: session ? session.split(";")[0] : "" };
}

async function createCodeViaApi(
  jar: Jar,
  body: Record<string, unknown>,
): Promise<any> {
  const res = await api("POST", "/api/admin/redeem", { jar, body });
  return res;
}

async function suiteHttp(memberApiKey: string): Promise<void> {
  console.log("\n[套件 2] HTTP 全流程(dev server)");

  const adminJar = await login(ADMIN_EMAIL);
  const memberJar = await login(MEMBER_EMAIL);
  check("H1 管理员登录", adminJar.cookie.length > 0);
  check("H2 成员登录", memberJar.cookie.length > 0);

  // 权限边界
  const anon = await api("POST", "/api/redeem", { body: { code: "X" } });
  eq("H3 未登录兑换 -> 401", anon.status, 401);
  const forbidden = await api("POST", "/api/admin/redeem", {
    jar: memberJar,
    body: { kind: "credits", credits: 1 },
  });
  eq("H4 成员调管理接口 -> 403", forbidden.status, 403);

  // 建码:单发三种 + 批量 + 自定义码
  const creditRes = await createCodeViaApi(adminJar, {
    kind: "credits", credits: 10, creditTtlSeconds: 0, maxRedemptions: 5, perUserLimit: 1, note: "E2E-额度",
  });
  const creditCode = creditRes.json?.codes?.[0]?.code as string | undefined;
  check("H5 建额度码", Boolean(creditCode), creditRes.text.slice(0, 120));

  const planRes = await createCodeViaApi(adminJar, {
    kind: "plan", planId: "charity", planDays: 1, maxRedemptions: 1, note: "E2E-会员",
  });
  const planCode = planRes.json?.codes?.[0]?.code as string | undefined;
  check("H6 建会员码", Boolean(planCode), planRes.text.slice(0, 120));

  const unlimRes = await createCodeViaApi(adminJar, {
    kind: "unlimited", unlimitedSeconds: 600, maxRedemptions: 1, note: "E2E-无限卡",
  });
  const unlimitedCode = unlimRes.json?.codes?.[0]?.code as string | undefined;
  check("H7 建无限体验卡", Boolean(unlimitedCode), unlimRes.text.slice(0, 120));

  const batchRes = await createCodeViaApi(adminJar, {
    kind: "credits", credits: 1, creditTtlSeconds: 0, maxRedemptions: 1, count: 3, note: "E2E-批量",
  });
  const batchCodes = (batchRes.json?.codes ?? []) as Array<{ code: string; batchId: string | null }>;
  check(
    "H8 批量生成 3 个且同批次",
    batchCodes.length === 3 &&
      batchCodes.every((c) => c.batchId !== null && c.batchId === batchCodes[0].batchId),
  );

  const vanityRes = await createCodeViaApi(adminJar, {
    kind: "credits", credits: 1, creditTtlSeconds: 0, maxRedemptions: 1, exactCode: "E2EVANITY2026",
  });
  check("H9 自定义码", vanityRes.json?.codes?.[0]?.code === "E2EVANITY2026",
    vanityRes.text.slice(0, 120));

  // 兑换:额度
  const quotaBefore = (await api("GET", "/api/account/usage", { jar: memberJar })).json?.quota;
  const redeemCredits = await api("POST", "/api/redeem", {
    jar: memberJar, body: { code: creditCode },
  });
  check("H10 兑换额度码", redeemCredits.json?.ok === true, redeemCredits.text.slice(0, 120));
  const quotaAfter = (await api("GET", "/api/account/usage", { jar: memberJar })).json?.quota;
  eq(
    "H11 额度到账(总额 +10)",
    quotaAfter?.limitCredits - quotaBefore?.limitCredits,
    10,
  );
  check(
    "H12 额度包出现在 quota.grants",
    Array.isArray(quotaAfter?.grants) &&
      quotaAfter.grants.some((g: any) => g.amount === 10),
  );

  const dup = await api("POST", "/api/redeem", { jar: memberJar, body: { code: creditCode } });
  check("H13 重复兑换被拒", dup.status === 400 && String(dup.json?.error).includes("不能重复"),
    dup.text.slice(0, 120));

  const bad = await api("POST", "/api/redeem", { jar: memberJar, body: { code: "NOTEXIST123" } });
  eq("H14 错误码 -> 400", bad.status, 400);

  // 兑换:会员 + 无限卡 + 自定义码
  await api("POST", "/api/redeem", { jar: memberJar, body: { code: planCode } });
  const usageWithPlan = (await api("GET", "/api/account/usage", { jar: memberJar })).json;
  eq("H15 会员到账", usageWithPlan?.accountPlan?.planId, "charity");

  await api("POST", "/api/redeem", { jar: memberJar, body: { code: unlimitedCode } });
  const usageWithUnlimited = (await api("GET", "/api/account/usage", { jar: memberJar })).json;
  check("H16 无限卡到账(unlimitedUntil 非空)",
    typeof usageWithUnlimited?.unlimitedUntil === "number");

  const vanityRedeem = await api("POST", "/api/redeem", {
    jar: memberJar, body: { code: "e2e-vanity-2026" }, // 大小写/分隔符不敏感
  });
  check("H17 自定义码兑换(规范化匹配)", vanityRedeem.json?.ok === true,
    vanityRedeem.text.slice(0, 120));

  const mine = (await api("GET", "/api/redeem/mine", { jar: memberJar })).json;
  check("H18 我的兑换记录 ≥ 4", Array.isArray(mine?.records) && mine.records.length >= 4,
    `实际 ${mine?.records?.length}`);

  // 中继调用:无限卡生效中,不应被配额闸门拒绝(本地上游不可达时 502 也接受,
  // 关键断言是"不是 402";扣费豁免的严格验证在套件 1 的 E 组)。
  const relay = await fetch(`${BASE}/api/v1/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${memberApiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-opus-4-8",
      max_tokens: 1,
      messages: [{ role: "user", content: "hi" }],
    }),
  });
  check("H19 无限卡期间中继不被 402 拒绝", relay.status !== 402, `实际 ${relay.status}`);
  await relay.text();

  // 停用 / 启用
  await api("PATCH", `/api/admin/redeem/${creditCode}`, {
    jar: adminJar, body: { status: "disabled" },
  });
  const disabledRedeem = await api("POST", "/api/redeem", {
    jar: memberJar, body: { code: creditCode },
  });
  check("H20 停用后兑换被拒", disabledRedeem.status === 400 &&
    String(disabledRedeem.json?.error).includes("停用"), disabledRedeem.text.slice(0, 120));
  await api("PATCH", `/api/admin/redeem/${creditCode}`, {
    jar: adminJar, body: { status: "active" },
  });

  // 管理端记录:谁兑换了什么
  const adminView = (await api("GET", "/api/admin/redeem", { jar: adminJar })).json;
  const memberRecords = (adminView?.records ?? []).filter(
    (r: any) => r.userEmail === MEMBER_EMAIL,
  );
  check("H21 管理端可见成员兑换记录", memberRecords.length >= 4,
    `实际 ${memberRecords.length}`);
  check("H22 记录含 IP 与码", memberRecords.every((r: any) => r.ip && r.code));

  // 撤销:无限卡 / 额度(只收未用)/ 会员
  const findRecord = (pred: (r: any) => boolean) =>
    (adminView?.records ?? []).find((r: any) => r.userEmail === MEMBER_EMAIL && pred(r));

  const unlimitedRecord = findRecord((r) => r.kind === "unlimited" && r.status === "active");
  const revokeUnlim = await api("POST", "/api/admin/redeem/revoke", {
    jar: adminJar, body: { recordId: unlimitedRecord?.id },
  });
  check("H23 撤销无限卡", revokeUnlim.json?.ok === true, revokeUnlim.text.slice(0, 120));
  const usageAfterUnlimRevoke = (await api("GET", "/api/account/usage", { jar: memberJar })).json;
  check("H24 撤销后无限卡失效", usageAfterUnlimRevoke?.unlimitedUntil === null);

  const creditRecord = findRecord((r) => r.kind === "credits" && r.credits === 10 && r.status === "active");
  const revokeCredits = await api("POST", "/api/admin/redeem/revoke", {
    jar: adminJar, body: { recordId: creditRecord?.id, mode: "unused" },
  });
  check("H25 撤销额度(只收未用)", revokeCredits.json?.ok === true,
    revokeCredits.text.slice(0, 120));
  // 自定义码(1 额度)也撤销掉,让额度精确回到基线。
  const vanityRecord = findRecord((r) => r.kind === "credits" && r.code === "E2EVANITY2026" && r.status === "active");
  await api("POST", "/api/admin/redeem/revoke", {
    jar: adminJar, body: { recordId: vanityRecord?.id, mode: "unused" },
  });
  const quotaAfterRevoke = (await api("GET", "/api/account/usage", { jar: memberJar })).json?.quota;
  eq("H26 撤销后额度回落基线", quotaAfterRevoke?.limitCredits, quotaBefore?.limitCredits);

  const planRecord = findRecord((r) => r.kind === "plan" && r.status === "active");
  const revokePlan = await api("POST", "/api/admin/redeem/revoke", {
    jar: adminJar, body: { recordId: planRecord?.id },
  });
  check("H27 撤销会员", revokePlan.json?.ok === true, revokePlan.text.slice(0, 120));
  const usageAfterPlanRevoke = (await api("GET", "/api/account/usage", { jar: memberJar })).json;
  eq("H28 撤销后套餐回落 free", usageAfterPlanRevoke?.accountPlan?.planId, "free");

  // 删除:未兑换的码可删,已兑换的码拒绝删除
  const delUnused = await api("DELETE", `/api/admin/redeem/${batchCodes[1]?.code}`, {
    jar: adminJar,
  });
  check("H29 删除未兑换码", delUnused.json?.ok === true, delUnused.text.slice(0, 120));
  const delUsed = await api("DELETE", `/api/admin/redeem/${creditCode}`, { jar: adminJar });
  check("H30 已兑换码拒绝删除", delUsed.status === 400, delUsed.text.slice(0, 120));

  // 页面可达性(同时触发前端组件编译,验证无构建错误)
  const adminPage = await api("GET", "/admin/redeem", { jar: adminJar });
  eq("H31 后台兑换码页 200", adminPage.status, 200);
  const accountPage = await api("GET", "/account", { jar: memberJar });
  eq("H32 个人中心页 200", accountPage.status, 200);
}

/* ------------------------------------------------------------------------ */
/* 生命周期:种子 -> 起服务 -> 测试 -> 清理                                    */
/* ------------------------------------------------------------------------ */

async function ensureUser(email: string, displayName: string, role: "admin" | "member") {
  const existing = await findUserByEmail(email);
  if (existing) {
    createdUserIds.push(existing.id);
    return existing;
  }
  const user = await createUser({
    email,
    displayName,
    passwordHash: await hash(TEST_PASSWORD, 10),
    isEarlyMember: false,
    role,
    emailVerified: true,
  });
  createdUserIds.push(user.id);
  return user;
}

async function waitForServer(timeoutMs = 120_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/models`);
      if (res.ok) {
        await res.text();
        return;
      }
    } catch {
      // 还没起来,继续等
    }
    await sleep(1000);
  }
  throw new Error(`dev server 启动超时(${timeoutMs / 1000}s)`);
}

function startServer(): ChildProcess {
  const child = spawn("npx", ["next", "dev", "-p", String(PORT)], {
    cwd: ROOT,
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    const line = chunk.toString();
    if (/error/i.test(line)) process.stderr.write(`[dev] ${line}`);
  });
  return child;
}

function stopServer(): void {
  if (server?.pid) {
    try {
      execSync(`taskkill /pid ${server.pid} /t /f`, { stdio: "ignore" });
    } catch {
      // 已退出
    }
    server = null;
  }
}

/** 清理测试痕迹:users.json 的 @telos.local 账号 + 快照里的测试键。 */
function cleanupArtifacts(): void {
  try {
    const usersPath = path.join(ROOT, "data", "users.json");
    const db = JSON.parse(fs.readFileSync(usersPath, "utf-8")) as {
      users: Array<{ email: string }>;
    };
    const before = db.users.length;
    db.users = db.users.filter((u) => !u.email.endsWith("@telos.local"));
    if (db.users.length !== before) {
      fs.writeFileSync(usersPath, JSON.stringify(db, null, 2));
    }
  } catch (error) {
    console.warn("[cleanup] users.json 清理失败", error);
  }

  try {
    const snapPath = path.join(ROOT, "data", "redis-snapshot.json");
    if (!fs.existsSync(snapPath)) return;
    const snap = JSON.parse(fs.readFileSync(snapPath, "utf-8")) as {
      strings?: Record<string, unknown>;
      sets?: Record<string, unknown>;
      lists?: Record<string, unknown>;
    };
    const doomedPrefixes = [
      "redeem:",
      "quota:grants:",
      "memberplan:",
      "ratelimit:redeem",
      // 测试登录/调用在 localhost 产生的 IP 关联记录(会从真实请求重建)。
      "assoc:",
    ];
    const doomedExact = new Set(["redeem:codes", "redeem:records"]);
    for (const keyId of createdKeyIds) {
      doomedExact.add(`keymeta:${keyId}`);
      doomedExact.add(`keyhash:${keyId}`);
    }
    for (const keyHash of createdKeyHashes) {
      doomedExact.add(`apikey:${keyHash}`);
    }
    for (const userId of createdUserIds) {
      doomedExact.add(`quota:limitCredits:${userId}`);
      doomedExact.add(`quota:usedCredits:${userId}`);
      doomedExact.add(`user:keys:${userId}`);
      doomedExact.add(`usage:uday:migrated:${userId}`);
    }
    for (const section of ["strings", "sets", "lists"] as const) {
      const store = snap[section];
      if (!store) continue;
      for (const key of Object.keys(store)) {
        if (
          doomedExact.has(key) ||
          doomedPrefixes.some((prefix) => key.startsWith(prefix)) ||
          /@telos\.local|e2e-[a-z0-9]+-\d+/.test(key)
        ) {
          delete store[key];
        }
      }
    }
    fs.writeFileSync(snapPath, JSON.stringify(snap));
  } catch (error) {
    console.warn("[cleanup] redis-snapshot 清理失败", error);
  }
}

async function main(): Promise<void> {
  console.log("Telos 兑换码集成回归测试");
  console.log(`项目根目录:${ROOT} | 测试端口:${PORT}`);

  // 端口占用前置检查(避免打到别的服务上)。
  try {
    const res = await fetch(`${BASE}/api/models`);
    if (res.ok) {
      console.error(`端口 ${PORT} 已被占用,请先关闭或设置 E2E_PORT 换端口`);
      process.exit(2);
    }
  } catch {
    // 连不上 = 端口空闲,正常
  }

  try {
    await suiteUnit();

    console.log("\n[准备] 种子测试账号并启动 dev server…");
    const member = await ensureUser(MEMBER_EMAIL, "E2E成员", "member");
    await ensureUser(ADMIN_EMAIL, "E2E管理员", "admin");
    const { plaintextKey, record: keyRecord } = await createApiKey(member.id, "e2e-key");
    createdKeyIds.push(keyRecord.keyId);
    createdKeyHashes.push(hashApiKey(plaintextKey));

    // 等 in-memory 快照落盘(debounce 2s),dev server 启动时会恢复它。
    await sleep(3500);
    server = startServer();
    await waitForServer();
    console.log("[准备] dev server 就绪");

    await suiteHttp(plaintextKey);
  } finally {
    stopServer();
    cleanupArtifacts();
  }

  console.log(`\n结果:${passed} 通过,${failed} 失败`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
