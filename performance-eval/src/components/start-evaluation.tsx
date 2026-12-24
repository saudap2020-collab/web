"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function StartEvaluationButton({ cycleId, evaluateeId, type, label = "ابدأ التقييم" }: { cycleId: string; evaluateeId: string; type: string; label?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const res = await fetch("/api/evaluations", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cycleId, evaluateeId, type }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(j.error ?? "تعذر بدء التقييم");
          setPending(false);
          return;
        }
        router.push(`/evaluations/${j.id}`);
      }}
    >
      {pending ? "…" : label}
    </Button>
  );
}
