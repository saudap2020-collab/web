"use client";

import { toast } from "sonner";

/** طلب JSON مع رسالة خطأ عربية */
export async function send(url: string, method: string, data?: unknown): Promise<Record<string, unknown> | null> {
  const res = await fetch(url, {
    method,
    headers: data instanceof FormData ? undefined : { "content-type": "application/json" },
    body: data instanceof FormData ? data : data === undefined ? undefined : JSON.stringify(data),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    toast.error(j.error ?? "تعذر التنفيذ");
    if (res.status === 401) window.location.assign("/login?expired=1");
    return null;
  }
  return j;
}
