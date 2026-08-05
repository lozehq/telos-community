"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";

// Mount gate: server + first client render return false, then true after
// hydration. Lets us read window-only values without a hydration mismatch and
// without calling setState inside an effect.
const subscribeToNothing = () => () => {};
const getMountedClientSnapshot = () => true;
const getMountedServerSnapshot = () => false;

type ApiKeyRecord = {
  keyId: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
};

type QuotaSnapshot = {
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
};

/**
 * Personal-center panel: credit quota progress, key list, create/revoke,
 * and copy-paste integration snippets for Claude Code + OpenAI clients.
 */
export function ApiKeysPanel() {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  // Only read the real origin after hydration; SSR/first render use a placeholder.
  const isMounted = useSyncExternalStore(
    subscribeToNothing,
    getMountedClientSnapshot,
    getMountedServerSnapshot,
  );
  const origin = isMounted ? window.location.origin : "https://<域名>";

  async function loadKeys() {
    try {
      const response = await fetch("/api/keys", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as {
        keys: ApiKeyRecord[];
        quota: QuotaSnapshot;
      };
      setKeys(data.keys ?? []);
      setQuota(data.quota ?? null);
    } catch {
      // ignore transient failures
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    // Local async loader so setState only runs after an await (lint-clean).
    const initialLoad = async () => {
      await loadKeys();
    };
    void initialLoad();
  }, []);

  async function handleCreate() {
    setIsCreating(true);
    setErrorMessage("");
    setFreshKey(null);
    try {
      const response = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName }),
      });
      const data = (await response.json()) as {
        error?: string;
        plaintextKey?: string;
      };
      if (!response.ok) {
        setErrorMessage(data.error ?? "创建失败");
        return;
      }
      setFreshKey(data.plaintextKey ?? null);
      setNewKeyName("");
      await loadKeys();
    } catch {
      setErrorMessage("网络异常，请稍后重试");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleRevoke(keyId: string) {
    try {
      const response = await fetch(`/api/keys/${keyId}`, { method: "DELETE" });
      if (response.ok) {
        await loadKeys();
      }
    } catch {
      // ignore
    }
  }

  async function copy(text: string, target: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget(null), 1500);
    } catch {
      // ignore
    }
  }

  const usedPct =
    quota && quota.limitCredits > 0
      ? Math.min(100, (quota.usedCredits / quota.limitCredits) * 100)
      : 0;

  return (
    <section className="space-y-6">
      <div className="flex items-center gap-2">
        <KeyRound className="size-5 text-neutral-700" />
        <h2 className="text-lg font-semibold text-neutral-900">免费 API</h2>
      </div>

      {/* Quota */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-sm text-neutral-400">剩余额度</p>
            <p className="mt-1 text-2xl font-semibold text-neutral-900">
              {quota ? formatCredits(quota.remainingCredits) : "—"}
              <span className="ml-1 text-sm font-normal text-neutral-400">
                / {quota ? formatCredits(quota.limitCredits) : "—"} 额度
              </span>
            </p>
          </div>
          <p className="text-xs text-neutral-400">
            已用 {quota ? formatCredits(quota.usedCredits) : "—"}
          </p>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-100">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              usedPct > 90 ? "bg-red-500" : "bg-violet-500",
            )}
            style={{ width: `${usedPct}%` }}
          />
        </div>
      </div>

      {/* Create */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <p className="text-sm font-medium text-neutral-900">创建 API 密钥</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            value={newKeyName}
            onChange={(event) => setNewKeyName(event.target.value)}
            placeholder="密钥名称（可选，如 Claude Code）"
            maxLength={40}
          />
          <Button onClick={handleCreate} disabled={isCreating}>
            {isCreating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              "创建密钥"
            )}
          </Button>
        </div>
        {errorMessage ? (
          <p className="mt-2 text-sm text-red-600">{errorMessage}</p>
        ) : null}

        {freshKey ? (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-xs font-medium text-emerald-800">
              密钥已创建，仅显示一次，请立即复制：
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1.5 font-mono text-xs text-neutral-800">
                {freshKey}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => copy(freshKey, "fresh")}
              >
                {copiedTarget === "fresh" ? (
                  <Check className="size-4 text-emerald-600" />
                ) : (
                  <Copy className="size-4" />
                )}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Keys list */}
      <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="border-b border-neutral-100 px-5 py-3">
          <p className="text-sm font-medium text-neutral-900">我的密钥</p>
        </div>
        {isLoading ? (
          <div className="px-5 py-8 text-center text-sm text-neutral-400">
            加载中…
          </div>
        ) : keys.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-neutral-400">
            还没有密钥，创建一个开始使用。
          </div>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {keys.map((key) => (
              <li
                key={key.keyId}
                className="flex items-center justify-between gap-3 px-5 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-neutral-900">
                    {key.name}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-neutral-400">
                    {key.prefix}••••••••　·　
                    {new Date(key.createdAt).toLocaleDateString("zh-CN")}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRevoke(key.keyId)}
                  className="text-neutral-400 hover:text-red-600"
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Integration snippets */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <p className="text-sm font-medium text-neutral-900">接入方式</p>

        <div className="mt-3 space-y-4">
          <div>
            <p className="mb-1.5 text-xs font-medium text-neutral-500">
              Claude Code（Anthropic 格式）
            </p>
            <SnippetBlock
              text={`export ANTHROPIC_BASE_URL="${origin}/api"\nexport ANTHROPIC_AUTH_TOKEN="sk-telos-你的密钥"`}
              onCopy={(t) => copy(t, "claude")}
              copied={copiedTarget === "claude"}
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-neutral-500">
              OpenAI 兼容工具
            </p>
            <SnippetBlock
              text={`base_url = "${origin}/api/v1"\napi_key  = "sk-telos-你的密钥"`}
              onCopy={(t) => copy(t, "openai")}
              copied={copiedTarget === "openai"}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function SnippetBlock({
  text,
  onCopy,
  copied,
}: {
  text: string;
  onCopy: (text: string) => void;
  copied: boolean;
}) {
  return (
    <div className="relative rounded-lg bg-neutral-900 p-3">
      <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-neutral-100">
        {text}
      </pre>
      <button
        type="button"
        onClick={() => onCopy(text)}
        className="absolute right-2 top-2 rounded-md p-1.5 text-neutral-400 transition hover:bg-white/10 hover:text-white"
        title="复制"
      >
        {copied ? (
          <Check className="size-3.5 text-emerald-400" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </button>
    </div>
  );
}
