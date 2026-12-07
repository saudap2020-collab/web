"use client";

import { useEffect, useRef, useState } from "react";

/**
 * تسجيل خروج تلقائي بعد فترة خمول (نفس المدة المطبقة في قاعدة البيانات).
 * - أي نشاط (ماوس/كيبورد/لمس) يعيد العداد، ويرسل ping للسيرفر كل دقيقتين كحد أقصى.
 * - قبل الخروج بدقيقة يظهر تنبيه.
 * - التزامن بين التبويبات عبر localStorage.
 */
export function IdleLogout({ minutes }: { minutes: number }) {
  const [warn, setWarn] = useState(false);
  const lastPing = useRef(Date.now());
  const limit = minutes * 60_000;

  useEffect(() => {
    const KEY = "pe:last-activity";
    const now = () => Date.now();
    const mark = () => {
      localStorage.setItem(KEY, String(now()));
      setWarn(false);
      if (now() - lastPing.current > 120_000) {
        lastPing.current = now();
        fetch("/api/auth/ping", { method: "POST" }).then((r) => {
          if (r.status === 401) logout();
        });
      }
    };
    const logout = async () => {
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      window.location.assign("/login?idle=1");
    };
    localStorage.setItem(KEY, String(now()));
    const events = ["mousemove", "keydown", "pointerdown", "scroll", "touchstart"] as const;
    let throttled = false;
    const onActivity = () => {
      if (throttled) return;
      throttled = true;
      setTimeout(() => (throttled = false), 5_000);
      mark();
    };
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = setInterval(() => {
      const last = Number(localStorage.getItem(KEY) ?? now());
      const idle = now() - last;
      if (idle >= limit) logout();
      else setWarn(idle >= limit - 60_000);
    }, 5_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      clearInterval(timer);
    };
  }, [limit]);

  if (!warn) return null;
  return (
    <div role="alert" className="fixed inset-x-0 bottom-4 z-50 mx-auto w-fit max-w-[90vw] rounded-lg border bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-lg dark:bg-amber-950 dark:text-amber-100">
      سيتم تسجيل خروجك خلال أقل من دقيقة بسبب عدم النشاط. حرّك الماوس أو اضغط أي زر للبقاء.
    </div>
  );
}
