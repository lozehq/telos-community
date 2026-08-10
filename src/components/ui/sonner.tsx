"use client";

import { Toaster as SonnerToaster } from "sonner";

/**
 * App toast host. Mounted once in the admin shell; call `toast.success(...)` /
 * `toast.error(...)` from anywhere (import { toast } from "sonner").
 */
export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      richColors
      closeButton
      toastOptions={{
        classNames: {
          toast: "rounded-lg border border-border shadow-lg",
        },
      }}
    />
  );
}
