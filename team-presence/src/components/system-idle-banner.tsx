"use client";

import { useEffect, useState } from "react";
import { MonitorSmartphone, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePresence } from "@/components/providers/presence-provider";

const DISMISS_KEY = "hadir:system-idle-banner-dismissed";

/** يطلب من الموظف تفعيل كشف الحركة على مستوى الجهاز (Chrome / Edge) */
export function SystemIdleBanner() {
  const { systemIdle, enableSystemIdle } = usePresence();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  if (systemIdle !== "prompt" || dismissed) return null;

  return (
    <div
      className="mb-5 flex flex-col gap-3 rounded-xl border border-primary/30 bg-accent/50 p-4 sm:flex-row sm:items-center"
      data-testid="system-idle-banner"
    >
      <MonitorSmartphone className="size-6 shrink-0 text-primary" />
      <div className="grid flex-1 gap-0.5 text-sm">
        <span className="font-semibold">خلّ «حاضر» يعرف إنك موجود حتى لو تشتغل في برنامج ثاني</span>
        <span className="text-muted-foreground">
          المتصفح بيعطي التطبيق معلومة وحدة بس: هل فيه حركة على الجهاز أو لا، وهل الشاشة مقفلة. ما نعرف وش البرنامج
          ولا وين الماوس.
        </span>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          data-testid="enable-system-idle"
          onClick={async () => {
            const r = await enableSystemIdle();
            if (r === "granted") toast.success("تم التفعيل: الحركة في أي برنامج تنحسب");
            else toast.error("ما تم التفعيل. تقدر تفعّله لاحقاً من إعدادات الموقع في المتصفح");
          }}
        >
          تفعيل
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="إخفاء"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(DISMISS_KEY, "1");
            } catch {}
          }}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
