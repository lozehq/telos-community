"use client";

import { useState, useSyncExternalStore } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Settings2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import type { ApiKeyRecord } from "@/components/account/account-dashboard";

type ModelAccess = { mode: "allow" | "deny"; models: string[] };
type ModelOption = { id: string; label: string };

// Mount gate: server + first client render return false, then true after
// hydration. Lets us read window-only values without a hydration mismatch and
// without calling setState inside an effect.
const subscribeToNothing = () => () => {};
const getMountedClientSnapshot = () => true;
const getMountedServerSnapshot = () => false;

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
}

function formatLastUsed(iso: string | null): string {
  if (!iso) return "从未使用";
  return `最近使用 ${new Date(iso).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" })}`;
}

/** 密钥模型权限的一句话摘要。 */
function accessSummary(access?: ModelAccess | null): string {
  if (!access || access.models.length === 0) return "全部模型";
  return access.mode === "allow"
    ? `仅 ${access.models.length} 个模型`
    : `禁用 ${access.models.length} 个模型`;
}

/** 模型访问规则编辑器:不限制 / 仅允许所选 / 禁止所选 + 模型多选。 */
function ModelAccessControl({
  models,
  value,
  onChange,
}: {
  models: ModelOption[];
  value: ModelAccess | null;
  onChange: (next: ModelAccess | null) => void;
}) {
  const mode = value ? value.mode : "all";
  const selected = new Set(value?.models ?? []);
  return (
    <div className="space-y-2">
      <Select
        value={mode}
        onChange={(e) => {
          const next = e.target.value;
          if (next === "all") {
            onChange(null);
          } else {
            onChange({
              mode: next === "deny" ? "deny" : "allow",
              models: value?.models ?? [],
            });
          }
        }}
        className="h-9"
      >
        <option value="all">不限制（全部模型可用）</option>
        <option value="allow">仅允许所选模型</option>
        <option value="deny">禁止所选模型（其余可用）</option>
      </Select>
      {mode !== "all" ? (
        <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-background/50 p-2.5">
          {models.length === 0 ? (
            <p className="text-xs text-muted-foreground">模型列表加载中…</p>
          ) : (
            models.map((model) => (
              <label
                key={model.id}
                className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
              >
                <input
                  type="checkbox"
                  className="size-3.5 accent-neutral-900"
                  checked={selected.has(model.id)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(model.id);
                    else next.delete(model.id);
                    onChange({
                      mode: mode === "deny" ? "deny" : "allow",
                      models: [...next],
                    });
                  }}
                />
                <span className="truncate">
                  {model.label}
                  <span className="ml-1 text-muted-foreground">({model.id})</span>
                </span>
              </label>
            ))
          )}
        </div>
      ) : null}
      {mode !== "all" && selected.size === 0 ? (
        <p className="text-[11px] text-amber-600">
          未选择任何模型，保存后将视为「不限制」。
        </p>
      ) : null}
    </div>
  );
}

/**
 * API key card: create, one-time plaintext reveal, list with confirmed revoke,
 * per-key model-access restriction, and copy-paste integration snippets. Data
 * is owned by AccountDashboard; this panel only triggers mutations and asks
 * the dashboard to refetch.
 */
export function ApiKeysPanel({
  keys,
  models,
  loading,
  onKeysChanged,
}: {
  keys: ApiKeyRecord[];
  models: ModelOption[];
  loading: boolean;
  onKeysChanged: () => Promise<void>;
}) {
  const [isCreating, setIsCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRecord | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  // 模型权限:创建时(默认收起、不限制)与编辑已有密钥。
  const [createAccess, setCreateAccess] = useState<ModelAccess | null>(null);
  const [showCreateAccess, setShowCreateAccess] = useState(false);
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editAccess, setEditAccess] = useState<ModelAccess | null>(null);
  const [isSavingAccess, setIsSavingAccess] = useState(false);

  // Only read the real origin after hydration; SSR/first render use a placeholder.
  const isMounted = useSyncExternalStore(
    subscribeToNothing,
    getMountedClientSnapshot,
    getMountedServerSnapshot,
  );
  const origin = isMounted ? window.location.origin : "https://<域名>";

  async function handleCreate() {
    setIsCreating(true);
    setErrorMessage("");
    setFreshKey(null);
    try {
      const response = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName, modelAccess: createAccess }),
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
      setCreateAccess(null);
      setShowCreateAccess(false);
      await onKeysChanged();
    } catch {
      setErrorMessage("网络异常，请稍后重试");
    } finally {
      setIsCreating(false);
    }
  }

  function startEditAccess(key: ApiKeyRecord) {
    if (editingKeyId === key.keyId) {
      setEditingKeyId(null);
      return;
    }
    setEditingKeyId(key.keyId);
    setEditAccess(
      key.modelAccess
        ? { mode: key.modelAccess.mode, models: [...key.modelAccess.models] }
        : null,
    );
  }

  async function handleSaveAccess() {
    if (!editingKeyId) return;
    setIsSavingAccess(true);
    try {
      const response = await fetch(`/api/keys/${editingKeyId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelAccess: editAccess }),
      });
      if (response.ok) {
        setEditingKeyId(null);
        await onKeysChanged();
      }
    } catch {
      // ignore
    } finally {
      setIsSavingAccess(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      const response = await fetch(`/api/keys/${revokeTarget.keyId}`, {
        method: "DELETE",
      });
      if (response.ok) {
        setRevokeTarget(null);
        await onKeysChanged();
      }
    } catch {
      // ignore
    } finally {
      setIsRevoking(false);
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="size-4" />
          API 密钥
          {keys.length > 0 ? (
            <span className="text-xs font-normal text-muted-foreground">
              {keys.length} 个
            </span>
          ) : null}
        </CardTitle>
        <CardDescription>
          密钥仅在创建时显示一次，请妥善保存；可为每个密钥限制可用模型
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Create */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={newKeyName}
            onChange={(event) => setNewKeyName(event.target.value)}
            placeholder="密钥名称（可选，如 Claude Code）"
            maxLength={40}
          />
          <Button
            onClick={handleCreate}
            disabled={isCreating}
            className="shrink-0"
          >
            {isCreating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              "创建密钥"
            )}
          </Button>
        </div>

        {/* Create: model access (collapsed by default = 不限制) */}
        <div className="rounded-lg border border-border bg-background/40 p-3">
          <button
            type="button"
            onClick={() => setShowCreateAccess((v) => !v)}
            className="flex w-full items-center justify-between text-left text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <Settings2 className="size-3.5" />
              模型权限
              <span className="font-normal">
                （{accessSummary(createAccess)}，默认全部可用）
              </span>
            </span>
            <span>{showCreateAccess ? "收起" : "展开"}</span>
          </button>
          {showCreateAccess ? (
            <div className="mt-3">
              <ModelAccessControl
                models={models}
                value={createAccess}
                onChange={setCreateAccess}
              />
            </div>
          ) : null}
        </div>

        {errorMessage ? (
          <p className="text-sm text-destructive">{errorMessage}</p>
        ) : null}

        {/* One-time plaintext reveal */}
        {freshKey ? (
          <div className="rounded-lg border border-success/40 bg-success/10 p-3">
            <p className="text-xs font-medium text-success">
              密钥已创建，仅显示一次，请立即复制：
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-card px-2 py-1.5 font-mono text-xs text-foreground">
                {freshKey}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => copy(freshKey, "fresh")}
              >
                {copiedTarget === "fresh" ? (
                  <Check className="size-4 text-success" />
                ) : (
                  <Copy className="size-4" />
                )}
              </Button>
            </div>
          </div>
        ) : null}

        {/* Keys list */}
        {loading ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            加载中…
          </p>
        ) : keys.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            还没有密钥，创建一个开始使用。
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {keys.map((key) => (
              <li key={key.keyId} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {key.name}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                      {key.prefix}••••••••
                      <span className="mx-1.5 text-border">|</span>
                      {formatDate(key.createdAt)} 创建
                      <span className="mx-1.5 text-border">|</span>
                      {formatLastUsed(key.lastUsedAt)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      模型权限:{accessSummary(key.modelAccess)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => startEditAccess(key)}
                      className="text-muted-foreground hover:text-foreground"
                      title="模型权限"
                    >
                      <Settings2 className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setRevokeTarget(key)}
                      className="text-muted-foreground hover:text-destructive"
                      title="吊销密钥"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                {editingKeyId === key.keyId ? (
                  <div className="mt-3 rounded-lg border border-border bg-background/40 p-3">
                    <ModelAccessControl
                      models={models}
                      value={editAccess}
                      onChange={setEditAccess}
                    />
                    <div className="mt-3 flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingKeyId(null)}
                      >
                        取消
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSaveAccess}
                        disabled={isSavingAccess}
                      >
                        {isSavingAccess ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          "保存"
                        )}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {/* Integration snippets */}
        <div className="border-t border-border pt-4">
          <p className="text-sm font-medium text-foreground">接入方式</p>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                Claude Code（Anthropic 格式）
              </p>
              <SnippetBlock
                text={`export ANTHROPIC_BASE_URL="${origin}/api"\nexport ANTHROPIC_AUTH_TOKEN="sk-telos-你的密钥"`}
                onCopy={(text) => copy(text, "claude")}
                copied={copiedTarget === "claude"}
              />
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                OpenAI 兼容工具
              </p>
              <SnippetBlock
                text={`export OPENAI_BASE_URL="${origin}/api/v1"\nexport OPENAI_API_KEY="sk-telos-你的密钥"`}
                onCopy={(text) => copy(text, "openai")}
                copied={copiedTarget === "openai"}
              />
            </div>
          </div>
        </div>
      </CardContent>

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        title="吊销密钥"
        description={
          revokeTarget
            ? `确定吊销「${revokeTarget.name}」（${revokeTarget.prefix}••••••••）吗？吊销后使用该密钥的调用将立即失败，且无法恢复。`
            : undefined
        }
        confirmText="吊销"
        destructive
        loading={isRevoking}
        onConfirm={handleConfirmRevoke}
      />
    </Card>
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
