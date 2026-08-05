import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = {
  title: "注册 · Telos",
  description: "加入 Telos，成为创始成员并获得按顺序编号的身份标识",
};

export default function RegisterPage() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-base-100 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <Link href="/" className="font-mono text-xl font-bold text-neutral-900">
            Telos
          </Link>
          <h1 className="mt-4 text-2xl font-semibold text-neutral-900">
            成为创始成员
          </h1>
          <p className="mt-2 text-sm text-neutral-500">
            现在注册将按顺序获得身份标识，例如「第 1 位创始成员」
          </p>
        </div>
        <RegisterForm />
      </div>
    </div>
  );
}
