"use client";

import { useState, useTransition } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormMessage } from "@/components/form-message";
import { inviteUser } from "./actions";

export function InviteUserButton() {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState("employee");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const res = await inviteUser({ email: String(f.get("email")), full_name: String(f.get("full_name")), role });
      if (!res.ok) return setError(res.error);
      toast.success(res.message);
      setOpen(false);
    });
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="invite-open">
        <UserPlus />
        دعوة مستخدم
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>دعوة مستخدم جديد</DialogTitle>
            <DialogDescription>بيوصله إيميل فيه رابط لتعيين كلمة المرور. حسابه يكون مفعّل مباشرة.</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="grid gap-4">
            <FormMessage>{error}</FormMessage>
            <div className="grid gap-2">
              <Label htmlFor="invite-name">الاسم الكامل</Label>
              <Input id="invite-name" name="full_name" required maxLength={120} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="invite-email">الإيميل</Label>
              <Input id="invite-email" name="email" type="email" dir="ltr" required />
            </div>
            <div className="grid gap-2">
              <Label>الدور</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="employee">موظف</SelectItem>
                  <SelectItem value="admin">مدير</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={pending} data-testid="invite-submit">
                {pending && <Loader2 className="animate-spin" />}
                إرسال الدعوة
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
