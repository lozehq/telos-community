import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "登录 · Telos",
  description: "登录 Telos AI 社区",
};

export default function LoginPage() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-base-100 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <Link href="/" className="font-mono text-xl font-bold text-neutral-900">
            Telos
          </Link>
          <h1 className="mt-4 text-2xl font-semibold text-neutral-900">登录</h1>
          <p className="mt-2 text-sm text-neutral-500">欢迎回来</p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
