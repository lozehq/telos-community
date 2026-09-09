/**
 * 管理后台 AI Agent 的循环引擎:调用上游 OpenAI 兼容接口,流式解析文本与
 * tool_calls,执行只读工具并把结果回注,直到模型给出最终回答。
 *
 * 上下文管理:发送前按模型 contextWindow 裁剪历史;循环中限制工具结果长度,
 * 超预算时把最老的工具结果替换为占位符。
 */

import type { ModelConfig } from "@/data/api-models";
import { getUpstreamConfig } from "@/lib/api-config-store";
import { withUpstreamDispatcher } from "@/lib/upstream-dispatcher";
import { buildSystemPrompt } from "@/lib/agent/system-prompt";
import {
  executeAgentTool,
  toolSchemasForUpstream,
  type AgentToolResult,
} from "@/lib/agent/tools";

/** 前端对话历史(只含用户/助手文本)。 */
export type AgentHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

/** 服务端 → 前端的 SSE 事件。 */
export type AgentEvent =
  | { type: "delta"; text: string }
  | { type: "tool_start"; name: string; args: Record<string, unknown> }
  | { type: "tool_done"; name: string; ok: boolean }
  | {
      type: "usage";
      promptTokens: number;
      completionTokens: number;
      contextWindow: number;
    }
  | { type: "error"; message: string }
  | { type: "done" };

type UpstreamToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type UpstreamMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: UpstreamToolCall[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

/** 单个工具结果的最大字符数,保护上下文。 */
const TOOL_RESULT_MAX_CHARS = 4000;
/** 工具调用轮次上限,防止模型陷入循环。 */
const MAX_TOOL_ITERATIONS = 8;

/* ------------------------------------------------------------------------ */
/* 上下文估算与裁剪                                                          */
/* ------------------------------------------------------------------------ */

/** 粗估 token:中日韩全角字符按 1,其余按 1/4。 */
function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const char of text) {
    if (/[⺀-鿿豈-﫿︰-﹏＀-￯]/.test(char)) cjk += 1;
    else other += 1;
  }
  return Math.ceil(cjk + other / 4);
}

function estimateMessages(messages: UpstreamMessage[]): number {
  let total = 0;
  for (const message of messages) {
    total += 4; // 每条消息的结构开销
    if (typeof message.content === "string") {
      total += estimateTokens(message.content);
    }
    if (message.role === "assistant" && message.tool_calls) {
      for (const call of message.tool_calls) {
        total += estimateTokens(call.function.name + call.function.arguments);
      }
    }
  }
  return total;
}

/** 历史预算:给系统提示词、工具结果与输出预留空间。 */
function historyBudget(contextWindow: number): number {
  return Math.floor(contextWindow * 0.55);
}

/** 从头部丢弃最早的对话,直到历史估算进入预算(至少保留最后两条)。 */
function trimHistory(
  history: AgentHistoryMessage[],
  contextWindow: number,
): AgentHistoryMessage[] {
  const budget = historyBudget(contextWindow);
  const trimmed = [...history];
  const estimate = () =>
    trimmed.reduce((sum, message) => sum + estimateTokens(message.content) + 4, 0);
  while (trimmed.length > 2 && estimate() > budget) {
    trimmed.shift();
  }
  return trimmed;
}

/** 循环内兜底:超预算时把最老的工具结果替换为占位符。 */
function shrinkToolResults(
  messages: UpstreamMessage[],
  contextWindow: number,
): void {
  const budget = Math.floor(contextWindow * 0.8);
  for (const message of messages) {
    if (estimateMessages(messages) <= budget) return;
    if (message.role === "tool" && message.content.length > 64) {
      message.content = "[历史工具结果已省略]";
    }
  }
}

/* ------------------------------------------------------------------------ */
/* 上游流式解析                                                              */
/* ------------------------------------------------------------------------ */

type StreamChunk = {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

type ParsedCompletion = {
  text: string;
  toolCalls: UpstreamToolCall[];
  promptTokens: number;
  completionTokens: number;
};

/** 解析上游 SSE 流:文本增量实时 emit,tool_calls 分片按 index 累积。 */
async function parseUpstreamStream(
  body: ReadableStream<Uint8Array>,
  emit: (event: AgentEvent) => void,
): Promise<ParsedCompletion> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  const toolCallsByIndex = new Map<number, UpstreamToolCall>();
  let promptTokens = 0;
  let completionTokens = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const rawEvent = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
      for (const line of rawEvent.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let chunk: StreamChunk;
        try {
          chunk = JSON.parse(payload) as StreamChunk;
        } catch {
          continue;
        }
        const delta = chunk.choices?.[0]?.delta;
        if (delta?.content) {
          text += delta.content;
          emit({ type: "delta", text: delta.content });
        }
        if (Array.isArray(delta?.tool_calls)) {
          for (const part of delta.tool_calls) {
            const index = typeof part.index === "number" ? part.index : 0;
            let accumulated = toolCallsByIndex.get(index);
            if (!accumulated) {
              accumulated = {
                id: part.id ?? `call_${index}`,
                type: "function",
                function: { name: "", arguments: "" },
              };
              toolCallsByIndex.set(index, accumulated);
            }
            if (part.id) accumulated.id = part.id;
            if (part.function?.name) {
              accumulated.function.name += part.function.name;
            }
            if (part.function?.arguments) {
              accumulated.function.arguments += part.function.arguments;
            }
          }
        }
        if (chunk.usage) {
          if (typeof chunk.usage.prompt_tokens === "number") {
            promptTokens = chunk.usage.prompt_tokens;
          }
          if (typeof chunk.usage.completion_tokens === "number") {
            completionTokens = chunk.usage.completion_tokens;
          }
        }
      }
    }
  }

  return {
    text,
    toolCalls: [...toolCallsByIndex.values()],
    promptTokens,
    completionTokens,
  };
}

/* ------------------------------------------------------------------------ */
/* 工具调用辅助                                                              */
/* ------------------------------------------------------------------------ */

function safeParseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function stringifyToolResult(result: AgentToolResult): string {
  const raw = result.ok
    ? JSON.stringify(result.data)
    : JSON.stringify({ error: result.error });
  if (raw.length <= TOOL_RESULT_MAX_CHARS) return raw;
  return `${raw.slice(0, TOOL_RESULT_MAX_CHARS)}…(结果过长已截断)`;
}

/* ------------------------------------------------------------------------ */
/* 主循环                                                                    */
/* ------------------------------------------------------------------------ */

export async function runAgentLoop(options: {
  model: ModelConfig;
  history: AgentHistoryMessage[];
  emit: (event: AgentEvent) => void;
}): Promise<void> {
  const { model, history, emit } = options;

  const upstream = await getUpstreamConfig();
  if (!upstream.baseUrl || !upstream.apiKey) {
    emit({
      type: "error",
      message:
        "上游 API 未配置(UPSTREAM_BASE_URL / UPSTREAM_API_KEY),请先到「API 中心」配置。",
    });
    return;
  }

  const trimmed = trimHistory(history, model.contextWindow);
  const messages: UpstreamMessage[] = [
    { role: "system", content: buildSystemPrompt(model) },
    ...trimmed.map((message): UpstreamMessage => {
      return message.role === "user"
        ? { role: "user", content: message.content }
        : { role: "assistant", content: message.content };
    }),
  ];
  const tools = toolSchemasForUpstream();
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration += 1) {
    let response: Response;
    try {
      response = await fetch(
        `${upstream.baseUrl}/v1/chat/completions`,
        withUpstreamDispatcher({
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${upstream.apiKey}`,
          },
          body: JSON.stringify({
            model: model.id,
            messages,
            tools,
            stream: true,
            stream_options: { include_usage: true },
          }),
        }),
      );
    } catch (error) {
      emit({
        type: "error",
        message: `上游请求失败:${error instanceof Error ? error.message : String(error)}`,
      });
      return;
    }

    if (!response.ok || !response.body) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      emit({
        type: "error",
        message: `上游返回 ${response.status}:${detail || "无响应体"}`,
      });
      return;
    }

    const parsed = await parseUpstreamStream(response.body, emit);
    totalPromptTokens += parsed.promptTokens;
    totalCompletionTokens += parsed.completionTokens;

    // 无工具调用 = 最终回答,结束。
    if (parsed.toolCalls.length === 0) {
      emit({
        type: "usage",
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        contextWindow: model.contextWindow,
      });
      emit({ type: "done" });
      return;
    }

    messages.push({
      role: "assistant",
      content: parsed.text || null,
      tool_calls: parsed.toolCalls,
    });

    for (const call of parsed.toolCalls) {
      const args = safeParseArgs(call.function.arguments);
      emit({ type: "tool_start", name: call.function.name, args });
      const result = await executeAgentTool(call.function.name, args);
      emit({ type: "tool_done", name: call.function.name, ok: result.ok });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: stringifyToolResult(result),
      });
    }

    shrinkToolResults(messages, model.contextWindow);
  }

  emit({
    type: "error",
    message: "工具调用轮次过多,已停止。请把问题拆小一点再试。",
  });
}
