"use client";

import { useState } from "react";
import { Check, ChevronDown, MessageSquareText, MonitorCheck, MonitorSmartphone, MonitorX, Sparkles, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusDot } from "@/components/status-dot";
import { usePresence } from "@/components/providers/presence-provider";
import { MAX_STATUS_MESSAGE, STATUS_META, type ManualStatus } from "@/lib/presence";
import { toast } from "sonner";

const OPTIONS: { value: ManualStatus | null; label: string; hint: string }[] = [
  { value: null, label: "تلقائي", hint: "متاح، ويصير بعيد بعد 5 دقائق بدون حركة" },
  { value: "in_meeting", label: STATUS_META.in_meeting.label, hint: "يظهر للفريق إنك في اجتماع" },
  { value: "dnd", label: STATUS_META.dnd.label, hint: "يغلب أي حالة ثانية" },
  { value: "brb", label: STATUS_META.brb.label, hint: "يُحسب كوقت بعيد" },
];

export function StatusPicker() {
  const { status, manual, message, setManual, setMessage, connection, systemIdle, enableSystemIdle } = usePresence();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const shown = connection === "offline" ? "offline" : status;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" data-testid="status-picker" className="gap-2">
            <StatusDot status={shown} />
            <span className="max-w-32 truncate">{STATUS_META[shown].label}</span>
            {connection === "offline" && <WifiOff className="text-muted-foreground" />}
            <ChevronDown className="opacity-50" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="text-xs text-muted-foreground">اختر حالتك</DropdownMenuLabel>
          {OPTIONS.map((o) => (
            <DropdownMenuItem
              key={o.value ?? "auto"}
              data-testid={`status-option-${o.value ?? "auto"}`}
              onSelect={() => setManual(o.value)}
              className="items-start py-2"
            >
              {o.value ? <StatusDot status={o.value} className="mt-1" /> : <Sparkles className="mt-0.5 text-emerald-600" />}
              <span className="grid flex-1 gap-0.5">
                <span>{o.label}</span>
                <span className="text-xs text-muted-foreground">{o.hint}</span>
              </span>
              {manual === o.value && <Check className="mt-0.5 text-primary" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-testid="status-message-open"
            onSelect={() => {
              setDraft(message ?? "");
              setOpen(true);
            }}
          >
            <MessageSquareText />
            {message ? <span className="truncate">«{message}»</span> : "إضافة رسالة حالة"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {systemIdle === "granted" && (
            <DropdownMenuItem disabled className="text-xs" data-testid="system-idle-on">
              <MonitorCheck className="text-emerald-600" />
              الحركة في أي برنامج على جهازك تنحسب
            </DropdownMenuItem>
          )}
          {systemIdle === "prompt" && (
            <DropdownMenuItem
              className="text-xs"
              onSelect={async () => {
                const r = await enableSystemIdle();
                if (r === "granted") toast.success("تم التفعيل: الحركة في أي برنامج تنحسب");
              }}
            >
              <MonitorSmartphone className="text-primary" />
              احسب الحركة في أي برنامج (تفعيل)
            </DropdownMenuItem>
          )}
          {systemIdle === "denied" && (
            <DropdownMenuItem disabled className="text-xs">
              <MonitorX />
              كشف الحركة على الجهاز مرفوض — فعّله من إعدادات الموقع
            </DropdownMenuItem>
          )}
          {systemIdle === "unsupported" && (
            <DropdownMenuItem disabled className="text-xs">
              <MonitorX />
              متصفحك يحسب الحركة داخل الصفحة فقط (Chrome أو Edge تدعم الجهاز كامل)
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>رسالة الحالة</DialogTitle>
            <DialogDescription>رسالة قصيرة يشوفها الفريق تحت اسمك (اختيارية)</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(draft);
              setOpen(false);
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="status-message">الرسالة</Label>
              <Input
                id="status-message"
                data-testid="status-message-input"
                value={draft}
                maxLength={MAX_STATUS_MESSAGE}
                placeholder="مثال: أشتغل على تقرير الربع"
                onChange={(e) => setDraft(e.target.value)}
                autoFocus
              />
              <span className="text-xs text-muted-foreground ltr-nums text-end">
                {draft.length}/{MAX_STATUS_MESSAGE}
              </span>
            </div>
            <DialogFooter>
              {message && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setMessage(null);
                    setOpen(false);
                  }}
                >
                  مسح الرسالة
                </Button>
              )}
              <Button type="submit" data-testid="status-message-save">
                حفظ
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
