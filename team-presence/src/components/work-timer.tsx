"use client";

import { useEffect, useState } from "react";
import { Loader2, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useWorkSession } from "@/components/providers/work-session-provider";
import { formatClock, formatTime } from "@/lib/time";

export function WorkTimer() {
  const { session, busy, start, end } = useWorkSession();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!session) return;
    const iv = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(iv);
  }, [session]);

  if (!session) {
    return (
      <Button size="sm" variant="success" onClick={start} disabled={busy} data-testid="start-shift">
        {busy ? <Loader2 className="animate-spin" /> : <Play />}
        بدء الدوام
      </Button>
    );
  }

  const elapsed = (now - new Date(session.started_at).getTime()) / 1000;

  return (
    <div className="flex items-center gap-2">
      <div
        className="flex items-center gap-2 rounded-md border bg-emerald-50 px-2.5 py-1 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        title={`بدأ الساعة ${formatTime(session.started_at)}`}
      >
        <span className="relative flex size-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
        </span>
        <span className="ltr-nums font-mono text-sm font-semibold" data-testid="shift-timer">
          {formatClock(elapsed)}
        </span>
      </div>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="outline" disabled={busy} data-testid="end-shift">
            {busy ? <Loader2 className="animate-spin" /> : <Square className="fill-current" />}
            إنهاء الدوام
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>إنهاء الدوام؟</AlertDialogTitle>
            <AlertDialogDescription>
              مدة الجلسة الحالية <span className="ltr-nums font-semibold">{formatClock(elapsed)}</span>. تقدر تبدأ جلسة جديدة
              بأي وقت.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction onClick={end} data-testid="confirm-end-shift">
              إنهاء الدوام
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
