import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/register-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = {
  title: "注册 · Telos",
  description: "加入 Telos，成为创始成员并获得按顺序编号的身份标识",
};

export default function RegisterPage() {
  return (
    <AuthShell
      eyebrow="创始成员 · Founder"
      title="成为 Telos 的创始成员"
      description="早期开放期内注册，将获得按注册顺序编号的永久身份，例如「第 1 位创始成员」。你们一起定义这个社区的开端。"
      bullets={[
        "创始成员专属身份，长期可见",
        "免费 API 额度，接入 Claude Code / OpenAI 工具",
        "优先参与话题共建与产品方向",
      ]}
      formTitle="创建账号"
      formSubtitle="现在注册即成为创始成员"
    >
      <RegisterForm />
    </AuthShell>
  );
}
