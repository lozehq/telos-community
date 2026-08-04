import Image from "next/image";
import Link from "next/link";

const LEAD = "这是一个所有人都在奔跑的时代。";

const BODY_PARAS_1 = [
  "跑向更大的模型，更强的算力，更接近“通用”的智能。人们把这条路叫做「通往 AGI 之路」，仿佛只要智能足够强大，它自己就是意义、就是终点、就是那个值得抵达的应许之地。",
  "我们想停下来，问一个更古老的问题：然后呢？",
  "两千年前，亚里士多德给世界留下一个词——Télos（Telos），目的、终极、万物存在的理由。他说：一把刀的 telos 是切割，一棵树的 telos 是生长。任何东西，只有指向它之外的某个目的，才谈得上“好”。",
];

const QUOTE_1 = "我们相信，智能也是如此。";

const BODY_PARAS_2 = [
  "一个再庞大的模型，如果不指向人的福祉、人的判断、人的尊严，它就只是一场华丽的空转——算力在燃烧，却没有方向。",
];

const QUOTE_2 = "智能不是它自己的终点。人，才是。";

const BODY_PARAS_3 = [
  "所以我们不追问“AI 能有多强”，我们追问“AI 为谁而强”。我们不为机器加冕，我们为人守位。在这条几乎所有人都朝着“造出更强的神”狂奔的路上，我们选择做那个逆向的坐标——把人重新放回智能的中心，放回它的顶端，放回它的目的。",
  "这不是对技术的恐惧，恰恰相反。我们热爱 AI，我们每天都在用它、拆解它、构建它。正因为我们离得足够近，才更清楚：越强的力量，越需要一个不动的原点，让它有方向、有边界、有意义。那个原点，就是人。",
];

const CARDS = [
  {
    number: "01",
    title: "发现",
    description:
      "筛选、评测、共建真正让人更自由的 AI 工具。标准只有一个：它是否放大了人，而不是替代了人。",
  },
  {
    number: "02",
    title: "思考",
    description:
      "讨论 AI 与人的边界、对齐与失控、便利与代价。我们不回避难题，因为“人如何掌控 AI”本身就是这个时代最重要的问题。",
  },
  {
    number: "03",
    title: "共守",
    description:
      "形成一套以人为本的共识与准星，让每一个走进来的人，都能带着清醒和判断去使用智能，而不是被智能悄悄使用。",
  },
] as const;

const CLOSING = [
  "别人在修一条通往 AGI 的路。我们守着那条通往人的路。",
  "智能是有目的的——那目的，就是我们自己。",
] as const;

function Paragraph({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-6 text-[1.1rem] leading-[2] text-neutral-900">{children}</p>
  );
}

export function AboutTelosContent() {
  return (
    <article className="about-page bg-white text-neutral-950">
      <section className="px-6 pb-12 pt-16 text-center sm:pt-20">
        <div className="mx-auto max-w-[820px]">
          <Image
            src="/brand/telos-logo.jpeg"
            alt="Telos"
            width={200}
            height={200}
            priority
            className="mx-auto mb-10 block size-[160px] rounded-[20px] object-cover shadow-[0_24px_70px_rgba(0,0,0,0.18)] sm:size-[200px]"
          />
          <p className="mb-4 text-sm tracking-[0.18em] text-neutral-500 uppercase">
            关于我们 · ABOUT TELOS
          </p>
          <h1 className="text-[clamp(2rem,5vw,3.4rem)] font-extrabold leading-[1.15] tracking-tight text-neutral-950">
            一切智能，以人为终点
          </h1>
        </div>
      </section>

      <section className="px-6 pb-20">
        <div className="mx-auto max-w-[820px]">
          <p className="mb-8 text-[1.5rem] font-semibold leading-[1.7] text-neutral-950">
            {LEAD}
          </p>

          {BODY_PARAS_1.map((paragraph) => (
            <Paragraph key={paragraph}>
              {paragraph.includes("然后呢？") ? (
                <>
                  我们想停下来，问一个更古老的问题：
                  <strong>然后呢？</strong>
                </>
              ) : paragraph.includes("Télos") ? (
                <>
                  两千年前，亚里士多德给世界留下一个词——
                  <em>Télos（Telos）</em>
                  ，目的、终极、万物存在的理由。他说：一把刀的 telos
                  是切割，一棵树的 telos
                  是生长。任何东西，只有指向它之外的某个目的，才谈得上“好”。
                </>
              ) : (
                paragraph
              )}
            </Paragraph>
          ))}

          <blockquote className="my-10 border-l-[5px] border-[#6d4aff] pl-4 text-[1.55rem] font-extrabold leading-[1.5] text-neutral-950">
            {QUOTE_1}
          </blockquote>

          {BODY_PARAS_2.map((paragraph) => (
            <Paragraph key={paragraph}>{paragraph}</Paragraph>
          ))}

          <blockquote className="my-10 border-l-[5px] border-[#6d4aff] pl-4 text-[1.55rem] font-extrabold leading-[1.5] text-neutral-950">
            {QUOTE_2}
          </blockquote>

          {BODY_PARAS_3.map((paragraph) => (
            <Paragraph key={paragraph}>
              {paragraph.includes("AI 为谁而强") ? (
                <>
                  所以我们不追问“AI 能有多强”，我们追问“
                  <strong>AI 为谁而强</strong>
                  ”。我们不为机器加冕，我们为人守位。在这条几乎所有人都朝着“造出更强的神”狂奔的路上，我们选择做那个逆向的坐标——把人重新放回智能的中心，放回它的顶端，放回它的目的。
                </>
              ) : (
                paragraph
              )}
            </Paragraph>
          ))}

          <h2 className="mt-12 mb-4 text-[clamp(1.8rem,4vw,2.6rem)] font-extrabold tracking-tight">
            Telos 就是这样一个社区
          </h2>
          <Paragraph>
            我们聚集的，不是“最会用工具的人”，而是始终把人放在 AI
            之上的人——开发者、创作者、研究者、思考者，以及所有还相信“技术应当服务于人、而非人服务于技术”的普通人。
          </Paragraph>

          <p className="mt-10 mb-6 text-[1.3rem] font-bold text-neutral-800">
            在这里，我们一起做三件事：
          </p>

          <div className="mb-14 grid grid-cols-1 gap-4 md:grid-cols-3">
            {CARDS.map((card) => (
              <div
                key={card.number}
                className="rounded-2xl border border-neutral-200 bg-neutral-50 p-7"
              >
                <div className="font-mono text-sm font-bold text-[#6d4aff]">
                  {card.number}
                </div>
                <div className="mt-2 mb-2 text-2xl font-extrabold">
                  {card.title}
                </div>
                <p className="m-0 text-[1.02rem] leading-[1.8] text-neutral-700">
                  {card.description}
                </p>
              </div>
            ))}
          </div>

          <div className="py-4 text-center">
            {CLOSING.map((line) => (
              <p
                key={line}
                className="my-2 text-[1.5rem] font-extrabold leading-[1.6] text-neutral-950"
              >
                {line}
              </p>
            ))}
          </div>

          <p className="pb-8 pt-6 text-center text-[1.15rem] text-neutral-500">
            这里是 Telos。欢迎来到智能的原点。
          </p>

          <div className="flex justify-center gap-3 pb-8">
            <Link
              href="/"
              className="inline-flex h-11 items-center justify-center rounded-md border border-neutral-200 bg-white px-5 text-sm font-medium text-neutral-900 transition hover:bg-neutral-50"
            >
              返回首页
            </Link>
            <Link
              href="/register"
              className="inline-flex h-11 items-center justify-center rounded-md bg-neutral-900 px-5 text-sm font-medium text-white transition hover:bg-neutral-800"
            >
              Join as Founder
            </Link>
          </div>
        </div>
      </section>
    </article>
  );
}
