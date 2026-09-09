/**
 * 调用扣费来源标签:付费 / 免费 / 会员 / 混合(一次调用可能同时扣多个桶)。
 * 数据来自结算时写入调用记录的 paidCredits / freeCredits / planCredits。
 * 老记录与失败/无限卡调用没有拆分(全为 0),不显示标签。
 */
export function BucketTag({
  call,
}: {
  call: {
    paidCredits?: number;
    freeCredits?: number;
    planCredits?: number;
  };
}) {
  const paid = call.paidCredits ?? 0;
  const free = call.freeCredits ?? 0;
  const plan = call.planCredits ?? 0;
  if (paid <= 0 && free <= 0 && plan <= 0) return null;

  let text = "混合";
  let className = "border-amber-300 bg-amber-50 text-amber-700";
  if (paid > 0 && free <= 0 && plan <= 0) {
    text = "付费";
    className = "border-emerald-300 bg-emerald-50 text-emerald-700";
  } else if (free > 0 && paid <= 0 && plan <= 0) {
    text = "免费";
    className = "border-sky-300 bg-sky-50 text-sky-700";
  } else if (plan > 0 && paid <= 0 && free <= 0) {
    text = "会员";
    className = "border-violet-300 bg-violet-50 text-violet-700";
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[10px] font-medium ${className}`}
      title={`付费 ${paid} / 免费 ${free} / 会员 ${plan}`}
    >
      {text}
    </span>
  );
}
