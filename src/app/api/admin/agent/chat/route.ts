import { NextResponse } from "next/server";
import {
  runAgentLoop,
  type AgentEvent,
  type AgentHistoryMessage,
} from "@/lib/agent/loop";
import {
  getEnabledModelConfigs,
  getModelConfig,
} from "@/lib/api-config-store";
import { requireAdminUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** 历史消息上限(条)与单条长度上限(字符),防止客户端发送超大请求体。 */
const MAX_HISTORY_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 4000;

function sseEncode(event: AgentEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * 管理后台 AI Agent 聊天入口(仅管理员)。
 * 入参:{ messages: {role, content}[], modelId?: string }
 * 返回:text/event-stream,事件见 AgentEvent(delta / tool_start / tool_done /
 * usage / error / done)。
 *
 * Agent 消耗的上游 token 不计入任何用户额度。
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const { messages: rawMessages, modelId } = (body ?? {}) as {
    messages?: unknown;
    modelId?: unknown;
  };

  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return NextResponse.json({ error: "缺少消息" }, { status: 400 });
  }

  const history: AgentHistoryMessage[] = [];
  for (const item of rawMessages.slice(-MAX_HISTORY_MESSAGES)) {
    if (!item || typeof item !== "object") continue;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim()
    ) {
      history.push({ role, content: content.slice(0, MAX_MESSAGE_CHARS) });
    }
  }
  if (history.length === 0 || history[history.length - 1].role !== "user") {
    return NextResponse.json(
      { error: "最后一条消息必须是用户消息" },
      { status: 400 },
    );
  }

  // 模型:优先管理员在前端选择的;否则默认启用模型中上下文窗口最大的
  // (Agent 需要大上下文装工具结果)。
  const requested =
    typeof modelId === "string" && modelId.trim()
      ? await getModelConfig(modelId.trim())
      : null;
  const enabled = await getEnabledModelConfigs();
  const model =
    requested ??
    enabled.reduce<(typeof enabled)[number] | null>(
      (best, item) =>
        best && best.contextWindow >= item.contextWindow ? best : item,
      null,
    );
  if (!model) {
    return NextResponse.json(
      { error: "暂无可用模型,请先在「API 中心」配置。" },
      { status: 503 },
    );
  }

  const stream = new ReadableStream<string>({
    async start(controller) {
      const emit = (event: AgentEvent) => {
        try {
          controller.enqueue(sseEncode(event));
        } catch {
          // 客户端已断开,忽略后续写入
        }
      };
      try {
        await runAgentLoop({ model, history, emit });
      } catch (error) {
        console.error("[admin/agent] loop failed", error);
        emit({ type: "error", message: "Agent 运行异常,请稍后重试" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream.pipeThrough(new TextEncoderStream()), {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
