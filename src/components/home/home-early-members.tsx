import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { EarlyMemberView } from "@/lib/community";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";

type HomeEarlyMembersProps = {
  isLoggedIn: boolean;
  members: EarlyMemberView[];
  totalCount: number;
};

export function HomeEarlyMembers({
  isLoggedIn,
  members,
  totalCount,
}: HomeEarlyMembersProps) {
  return (
    <section id="early-members" className="bg-card">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-20">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <p className="text-sm font-medium tracking-[0.16em] text-muted-foreground">
              创始成员
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              一起定义社区的开端
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-7 text-muted-foreground sm:text-base">
              现在加入，会获得按注册顺序编号的永久身份，例如「第 1
              位创始成员」。你们将一起定义话题、作品标准，以及社区如何成长。
            </p>

            <ul className="mt-6 space-y-2 text-sm text-muted-foreground">
              <li>· 创始成员身份标识，按注册顺序编号</li>
              <li>· 优先参与话题共建与内容试运行</li>
              <li>· 影响后续产品方向的早期反馈通道</li>
            </ul>

            <div className="mt-8 flex flex-wrap gap-3">
              {isLoggedIn ? (
                <Button asChild>
                  <Link href="/account">查看我的身份</Link>
                </Button>
              ) : (
                <Button asChild>
                  <Link href="/register">成为创始成员</Link>
                </Button>
              )}
              <Button asChild variant="outline">
                <Link href="/about">了解 Telos</Link>
              </Button>
            </div>
          </div>

          <div className="rounded-3xl border border-border bg-secondary p-6">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-muted-foreground">成员墙</p>
              <p className="text-xs text-muted-foreground">共 {totalCount} 位</p>
            </div>

            {members.length === 0 ? (
              <div className="mt-8 rounded-2xl border border-dashed border-border bg-card px-4 py-10 text-center">
                <p className="text-sm text-muted-foreground">
                  还没有创始成员，成为第 1 位共建者。
                </p>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-4 gap-3">
                {members.map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-col items-center gap-2 text-center"
                    title={
                      member.founderRank
                        ? `${member.displayName} · ${formatFounderBadgeTitle(member.founderRank)}`
                        : member.displayName
                    }
                  >
                    <div
                      className={`flex size-12 items-center justify-center rounded-full text-sm font-semibold ${member.accentColor}`}
                    >
                      {member.initial}
                    </div>
                    <p className="w-full truncate text-xs text-muted-foreground">
                      {member.displayName}
                    </p>
                    {member.founderRank ? (
                      <p className="w-full truncate text-[10px] font-medium text-violet-600">
                        {formatFounderBadgeTitle(member.founderRank)}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            <p className="mt-6 text-center text-xs text-muted-foreground">
              数据来自真实注册用户（仅展示创始成员）
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
