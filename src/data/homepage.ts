import {
  BarChart3,
  Bot,
  HelpCircle,
  ImageIcon,
  Sparkles,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type TopicCard = {
  id: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  tag: string;
};

export const homepageTopics: TopicCard[] = [
  {
    id: "topic-models",
    title: "模型对比",
    description: "实测、评测与选型经验，帮你少踩坑。",
    href: "#feed",
    icon: BarChart3,
    tag: "选型",
  },
  {
    id: "topic-agents",
    title: "Agent 实践",
    description: "工作流、工具链与自动化案例。",
    href: "#feed",
    icon: Bot,
    tag: "Agent",
  },
  {
    id: "topic-prompts",
    title: "提示词工坊",
    description: "可复制、可迭代的高质量 Prompt。",
    href: "#feed",
    icon: Sparkles,
    tag: "Prompt",
  },
  {
    id: "topic-works",
    title: "作品展示",
    description: "图像、视频、应用与工作流成品。",
    href: "#works",
    icon: ImageIcon,
    tag: "作品",
  },
  {
    id: "topic-qa",
    title: "问答求助",
    description: "部署踩坑、报错排查与经验互助。",
    href: "#feed",
    icon: HelpCircle,
    tag: "问答",
  },
  {
    id: "topic-workflow",
    title: "工作流复盘",
    description: "从想法到上线的完整链路拆解。",
    href: "#feed",
    icon: Workflow,
    tag: "流程",
  },
];
