import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = {
  title: "登录 · Telos",
  description: "登录 Telos AI 社区",
};

export default function LoginPage() {
  return (
    <AuthShell
      eyebrow="欢迎回来 · Welcome"
      title="回到智能的原点"
      description="登录后可查看你的创始成员身份、免费 API 密钥与额度，并在个人中心管理调用。"
      bullets={[
        "查看创始成员编号与身份",
        "管理 API 密钥与调用额度",
        "浏览已接入的全部模型",
      ]}
      formTitle="登录"
      formSubtitle="欢迎回来，继续共建 Telos"
    >
      <LoginForm />
    </AuthShell>
  );
}
