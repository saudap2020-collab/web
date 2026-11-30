"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/form-message";
import { editSession } from "@/app/(app)/admin/reports/actions";
import { toZonedInputValue } from "@/lib/time";
import { APP_TIMEZONE } from "@/lib/env";

export function EditSessionButton({
  session,
  employeeName,
}: {
  session: { id: string; started_at: string; ended_at: string | null };
  employeeName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const started = String(f.get("started_at"));
    const ended = String(f.get("ended_at") || "");
    setError(null);
    startTransition(async () => {
      const res = await editSession({
        id: session.id,
        started_at: started,
        ended_at: ended || null,
        note: String(f.get("note") || ""),
      });
      if (!res.ok) return setError(res.error);
      toast.success(res.message);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button variant="ghost" size="icon" aria-label="تعديل الجلسة" onClick={() => setOpen(true)} data-testid="edit-session">
        <Pencil />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تعديل جلسة {employeeName}</DialogTitle>
            <DialogDescription>
              الأوقات بتوقيت {APP_TIMEZONE === "Asia/Riyadh" ? "الرياض" : APP_TIMEZONE}. يتسجّل اسمك ووقت التعديل.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="grid gap-4">
            <FormMessage>{error}</FormMessage>
            <div className="grid gap-2">
              <Label htmlFor="started_at">البداية</Label>
              <Input
                id="started_at"
                name="started_at"
                type="datetime-local"
                dir="ltr"
                required
                defaultValue={toZonedInputValue(session.started_at)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ended_at">النهاية</Label>
              <Input
                id="ended_at"
                name="ended_at"
                type="datetime-local"
                dir="ltr"
                required={!!session.ended_at}
                defaultValue={session.ended_at ? toZonedInputValue(session.ended_at) : ""}
                data-testid="edit-session-end"
              />
              {!session.ended_at && (
                <span className="text-xs text-muted-foreground">الجلسة جارية. حدد وقت نهاية لإغلاقها (مثلاً إذا نسي ينهي الدوام).</span>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="note">ملاحظة (اختياري)</Label>
              <Textarea id="note" name="note" maxLength={500} placeholder="سبب التعديل" />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={pending} data-testid="edit-session-save">
                {pending && <Loader2 className="animate-spin" />}
                حفظ
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
