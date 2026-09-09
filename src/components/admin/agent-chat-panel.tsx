"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Bot,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  SendHorizonal,
  Settings,
  User,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AgentMarkdown } from "@/components/admin/agent-markdown";
import { cn } from "@/lib/utils";

export type AgentModelOption = {
  id: string;
  label: string;
  contextWindow: number;
};

type ToolTrace = {
  name: string;
  args: Record<string, unknown>;
  ok?: boolean;
};

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  /** 助手消息产生过程中的工具调用记录。 */
  tools?: ToolTrace[];
};

type UsageInfo = {
  promptTokens: number;
  completionTokens: number;
  contextWindow: number;
};

/** 服务端 SSE 事件的客户端镜像(与 src/lib/agent/loop.ts 的 AgentEvent 一致)。 */
type AgentEventPayload =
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

const EXAMPLE_QUESTIONS = [
  "今天平台用量怎么样?环比昨天呢?",
  "最近 7 天哪个模型最烧钱?",
  "现在各模型的健康状态如何?",
];

/* ------------------------------------------------------------------------ */
/* 模型选择持久化(localStorage,useSyncExternalStore 避免 hydration 不一致)   */
/* ------------------------------------------------------------------------ */

const MODEL_STORAGE_KEY = "telos-admin-agent-model";
const modelListeners = new Set<() => void>();

function subscribeModelPreference(callback: () => void): () => void {
  modelListeners.add(callback);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", callback);
  }
  return () => {
    modelListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", callback);
    }
  };
}

function getModelPreference(): string | null {
  try {
    return localStorage.getItem(MODEL_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getModelPreferenceServer(): string | null {
  return null;
}

function setModelPreference(modelId: string): void {
  try {
    localStorage.setItem(MODEL_STORAGE_KEY, modelId);
  } catch {
    // ignore storage errors
  }
  modelListeners.forEach((listener) => listener());
}

/* ------------------------------------------------------------------------ */
/* 展示辅助                                                                  */
/* ------------------------------------------------------------------------ */

function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

function summarizeArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) return "";
  const raw = entries
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(" ");
  return raw.length > 40 ? `${raw.slice(0, 40)}…` : raw;
}

/** 上下文占用条:随对话增长,超过 80% 变红提示该开新对话了。 */
function ContextMeter({ usage }: { usage: UsageInfo }) {
  const percent =
    usage.contextWindow > 0
      ? Math.min(100, (usage.promptTokens / usage.contextWindow) * 100)
      : 0;
  return (
    <div
      className="flex items-center gap-1.5 text-[10px] text-muted-foreground"
      title={`本轮 prompt ${usage.promptTokens.toLocaleString()} tokens / 上下文窗口 ${usage.contextWindow.toLocaleString()}`}
    >
      <span>上下文</span>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            percent > 80 ? "bg-destructive" : "bg-brand",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className="tabular-nums">
        {formatCompact(usage.promptTokens)}/{formatCompact(usage.contextWindow)}
      </span>
    </div>
  );
}

function ToolTraceChip({ trace }: { trace: ToolTrace }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]",
        trace.ok === false
          ? "border-destructive/40 bg-destructive/10 text-destructive"
          : "border-border bg-muted/60 text-muted-foreground",
      )}
      title={JSON.stringify(trace.args)}
    >
      <Wrench className="size-3 shrink-0" />
      <span className="truncate">{trace.name}</span>
      {summarizeArgs(trace.args) ? (
        <span className="truncate opacity-70">{summarizeArgs(trace.args)}</span>
      ) : null}
    </span>
  );
}

/** 打字机式呼吸圆点(比转圈更轻量)。 */
function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-1 py-1.5" aria-label="思考中">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="size-1.5 animate-pulse rounded-full bg-muted-foreground/70"
          style={{ animationDelay: `${index * 200}ms` }}
        />
      ))}
    </span>
  );
}

function MessageBubble({
  message,
  streaming,
}: {
  message: ChatMessage;
  streaming: boolean;
}) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="flex max-w-[85%] items-start gap-2.5">
          <div className="rounded-2xl rounded-tr-md bg-neutral-900 px-4 py-2.5 text-sm leading-6 whitespace-pre-wrap text-white shadow-sm">
            {message.content}
          </div>
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700">
            <User className="size-4" />
          </span>
        </div>
      </div>
    );
  }

  const showThinking =
    streaming && !message.content && (message.tools?.length ?? 0) === 0;

  return (
    <div className="flex justify-start">
      <div className="flex max-w-[95%] items-start gap-2.5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-violet-300">
          <Bot className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-2.5">
          {message.tools && message.tools.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {message.tools.map((trace, index) => (
                <ToolTraceChip key={index} trace={trace} />
              ))}
            </div>
          ) : null}
          <div className="rounded-2xl rounded-tl-md bg-muted/50 px-3.5 py-2.5 text-sm text-foreground">
            {showThinking ? <ThinkingDots /> : <AgentMarkdown content={message.content} />}
            {streaming && message.content ? (
              <span className="ml-0.5 inline-block size-2 animate-pulse rounded-full bg-brand align-middle" />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* 主面板(嵌入悬浮窗,状态在内存中:跨页面保留,刷新清空)                    */
/* ------------------------------------------------------------------------ */

export function AgentChatPanel({
  models,
  open,
  expanded,
  onToggleExpand,
  onOpenSettings,
}: {
  models: AgentModelOption[];
  open: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onOpenSettings: () => void;
}) {
  // 默认选上下文窗口最大的模型(Agent 需要大上下文装工具结果)。
  const defaultModelId = models.reduce<string>(
    (best, model) =>
      !best ||
      model.contextWindow >
        (models.find((item) => item.id === best)?.contextWindow ?? 0)
        ? model.id
        : best,
    "",
  );
  const storedPreference = useSyncExternalStore(
    subscribeModelPreference,
    getModelPreference,
    getModelPreferenceServer,
  );
  const modelId =
    storedPreference && models.some((model) => model.id === storedPreference)
      ? storedPreference
      : defaultModelId;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 新内容到达或重新打开面板时滚到底部(只动 DOM,不触发 setState)。
  useEffect(() => {
    const container = scrollRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages, open]);

  const send = useCallback(
    async (preset?: string) => {
      const question = (preset ?? input).trim();
      if (!question || sending) return;

      const history: ChatMessage[] = [
        ...messages,
        { role: "user", content: question },
      ];
      setMessages([...history, { role: "assistant", content: "", tools: [] }]);
      setInput("");
      setSending(true);

      /** 更新最后一条(助手)消息。 */
      const patchLastAssistant = (
        patch: (message: ChatMessage) => ChatMessage,
      ) => {
        setMessages((current) => {
          const next = [...current];
          const lastIndex = next.length - 1;
          const last = next[lastIndex];
          if (last?.role === "assistant") {
            next[lastIndex] = patch(last);
          }
          return next;
        });
      };

      const applyEvent = (event: AgentEventPayload) => {
        switch (event.type) {
          case "delta":
            patchLastAssistant((message) => ({
              ...message,
              content: message.content + event.text,
            }));
            break;
          case "tool_start":
            patchLastAssistant((message) => ({
              ...message,
              tools: [
                ...(message.tools ?? []),
                { name: event.name, args: event.args },
              ],
            }));
            break;
          case "tool_done":
            patchLastAssistant((message) => {
              const tools = [...(message.tools ?? [])];
              // 从后往前找第一个同名且未完成的调用。
              for (let index = tools.length - 1; index >= 0; index -= 1) {
                if (
                  tools[index].name === event.name &&
                  tools[index].ok === undefined
                ) {
                  tools[index] = { ...tools[index], ok: event.ok };
                  break;
                }
              }
              return { ...message, tools };
            });
            break;
          case "usage":
            setUsage({
              promptTokens: event.promptTokens,
              completionTokens: event.completionTokens,
              contextWindow: event.contextWindow,
            });
            break;
          case "error":
            toast.error(event.message);
            patchLastAssistant((message) => ({
              ...message,
              content: message.content
                ? `${message.content}\n\n⚠️ ${event.message}`
                : `⚠️ ${event.message}`,
            }));
            break;
          case "done":
            break;
        }
      };

      try {
        const response = await fetch("/api/admin/agent/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: history.map(({ role, content }) => ({ role, content })),
            modelId,
          }),
        });
        if (!response.ok || !response.body) {
          const detail = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(detail?.error ?? `请求失败(${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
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
              if (!payload) continue;
              let event: AgentEventPayload;
              try {
                event = JSON.parse(payload) as AgentEventPayload;
              } catch {
                continue;
              }
              applyEvent(event);
            }
          }
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "网络异常,请稍后重试",
        );
        // 请求都没发出去时,移除空的助手占位消息。
        setMessages((current) => {
          const next = [...current];
          const last = next[next.length - 1];
          if (
            last &&
            last.role === "assistant" &&
            !last.content &&
            (last.tools?.length ?? 0) === 0
          ) {
            next.pop();
          }
          return next;
        });
      } finally {
        setSending(false);
      }
    },
    [input, messages, modelId, sending],
  );

  function resetConversation() {
    if (sending) return;
    setMessages([]);
    setUsage(null);
  }

  const iconButton =
    "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* 标题行:标题 + 设置 + 新对话 */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-3 py-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Bot className="size-4 text-violet-500" />
          AI 助手
        </span>
        <span className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleExpand}
            className={iconButton}
            title={expanded ? "还原窗口" : "放大窗口"}
            aria-label={expanded ? "还原窗口" : "放大窗口"}
          >
            {expanded ? (
              <Minimize2 className="size-4" />
            ) : (
              <Maximize2 className="size-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className={iconButton}
            title="监控设置"
          >
            <Settings className="size-4" />
          </button>
          <button
            type="button"
            onClick={resetConversation}
            disabled={sending || messages.length === 0}
            className={iconButton}
            title="新对话"
          >
            <RotateCcw className="size-4" />
          </button>
        </span>
      </div>

      {/* 模型行:模型选择 + 上下文占用 */}
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-1.5">
        <select
          value={modelId}
          onChange={(event) => setModelPreference(event.target.value)}
          disabled={sending || models.length === 0}
          className="h-7 max-w-44 truncate rounded-md border border-border bg-background px-1.5 text-xs text-foreground focus-visible:outline-none"
        >
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.label} · {formatCompact(model.contextWindow)}
            </option>
          ))}
        </select>
        {usage ? <ContextMeter usage={usage} /> : null}
      </div>

      {/* 消息区 */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3.5 py-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3.5 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-neutral-900 text-violet-300">
              <Bot className="size-5" />
            </span>
            <div>
              <p className="text-sm font-medium text-foreground">
                后台只读分析助手
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                用量、账号、API 审计、兑换码、风控关联、访问分析
                <br />
                回答支持表格与图表,随时问我
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {EXAMPLE_QUESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => void send(question)}
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className={cn("space-y-5", expanded && "mx-auto max-w-4xl")}>
            {messages.map((message, index) => (
              <MessageBubble
                key={index}
                message={message}
                streaming={sending && index === messages.length - 1}
              />
            ))}
          </div>
        )}
      </div>

      {/* 输入区 */}
      <form
        className="shrink-0 border-t border-border p-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className={cn("flex items-end gap-2", expanded && "mx-auto w-full max-w-4xl")}>
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              // Enter 发送、Shift+Enter 换行;中文输入法组词期间不触发。
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void send();
              }
            }}
            rows={2}
            disabled={sending}
            placeholder="提问:今天用量如何?哪个账号消耗最多?…"
            className="max-h-32 min-h-9 flex-1 resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          />
          <Button
            type="submit"
            size="sm"
            disabled={sending || !input.trim()}
            className="h-9"
          >
            {sending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <SendHorizonal className="size-4" />
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
