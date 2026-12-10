"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function ReopenButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        if (!confirm("إرجاع التقييم إلى مسودة ليتمكن المقيِّم من تعديله؟")) return;
        const res = await fetch(`/api/evaluations/${id}/reopen`, { method: "POST" });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return toast.error(j.error ?? "تعذر التنفيذ");
        toast.success("أُعيد التقييم إلى مسودة");
        router.refresh();
      }}
    >
      إعادة فتح التقييم للمقيِّم
    </Button>
  );
}
