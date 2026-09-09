/**
 * AI Agent 只读工具冒烟测试:逐一执行注册表里的工具,确认不抛异常、
 * 输出可 JSON 序列化。无 Redis 时走内存存储,空数据也算通过。
 *
 * 运行:pnpm test:agent-tools(见 package.json scripts)
 */

import { AGENT_TOOLS, executeAgentTool } from "../src/lib/agent/tools";

async function main(): Promise<void> {
  console.log(`共 ${AGENT_TOOLS.length} 个工具,逐一冒烟…\n`);

  // 需要参数的工具的示例入参。
  const sampleArgs: Record<string, Record<string, unknown>> = {
    get_site_usage_range: { days: 3 },
    get_model_usage: { days: 3 },
    list_accounts: { limit: 5 },
    get_account_detail: { query: "nobody@example.com" }, // 预期返回"未找到"错误对象,也算通过
    get_recent_api_calls: { limit: 5 },
    list_redeem_codes: { limit: 5 },
    get_redemption_records: { limit: 5 },
    get_ip_associations: { ip: "127.0.0.1" },
  };

  let failed = 0;
  for (const tool of AGENT_TOOLS) {
    const args = sampleArgs[tool.name] ?? {};
    const started = Date.now();
    const result = await executeAgentTool(tool.name, args);
    const elapsed = Date.now() - started;

    if (!result.ok) {
      // get_account_detail 查不到账号是预期行为
      const expected =
        tool.name === "get_account_detail" && result.error.includes("未找到");
      if (expected) {
        console.log(`  ok  ${tool.name} (预期的"未找到"分支, ${elapsed}ms)`);
        continue;
      }
      failed += 1;
      console.error(`  FAIL ${tool.name}: ${result.error}`);
      continue;
    }

    try {
      const size = JSON.stringify(result.data).length;
      console.log(`  ok  ${tool.name} (${elapsed}ms, 输出 ${size} 字符)`);
    } catch {
      failed += 1;
      console.error(`  FAIL ${tool.name}: 输出无法 JSON 序列化`);
    }
  }

  console.log(
    failed === 0
      ? `\n全部 ${AGENT_TOOLS.length} 个工具冒烟通过。`
      : `\n${failed} 个工具失败。`,
  );
  process.exit(failed === 0 ? 0 : 1);
}

void main();
