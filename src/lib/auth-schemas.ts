import { z } from "zod";

export const registerFormSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "昵称至少 2 个字符")
    .max(32, "昵称最多 32 个字符"),
  email: z.string().trim().email("请输入有效邮箱"),
  password: z
    .string()
    .min(6, "密码至少 6 位")
    .max(72, "密码过长"),
});

export const loginFormSchema = z.object({
  email: z.string().trim().email("请输入有效邮箱"),
  password: z.string().min(1, "请输入密码"),
});
