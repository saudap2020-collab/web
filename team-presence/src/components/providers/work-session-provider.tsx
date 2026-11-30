"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { HEARTBEAT_MS } from "@/lib/env";
import type { WorkSession } from "@/lib/types";
import { usePresence } from "./presence-provider";

interface WorkSessionContextValue {
  session: WorkSession | null;
  busy: boolean;
  start: () => Promise<void>;
  end: () => Promise<void>;
}

const WorkSessionContext = createContext<WorkSessionContextValue | null>(null);

export function useWorkSession() {
  const ctx = useContext(WorkSessionContext);
  if (!ctx) throw new Error("useWorkSession must be used inside <WorkSessionProvider>");
  return ctx;
}

const BC_NAME = "hadir-work-session";
const asSession = (d: unknown): WorkSession | null =>
  d && typeof d === "object" && (d as WorkSession).id && !(d as WorkSession).ended_at ? (d as WorkSession) : null;

export function WorkSessionProvider({
  initialSession,
  children,
}: {
  initialSession: WorkSession | null;
  children: React.ReactNode;
}) {
  const { status, onIdleGap } = usePresence();
  const [session, setSession] = useState<WorkSession | null>(initialSession);
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const bcRef = useRef<BroadcastChannel | null>(null);

  // مزامنة بين التبويبات
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel(BC_NAME);
    bc.onmessage = (e) => setSession(asSession(e.data));
    bcRef.current = bc;
    return () => bc.close();
  }, []);

  const apply = useCallback((s: WorkSession | null, broadcast = true) => {
    setSession(s);
    if (broadcast) bcRef.current?.postMessage(s);
  }, []);

  const start = useCallback(async () => {
    setBusy(true);
    const { data, error } = await createClient().rpc("start_work_session", { p_status: status });
    setBusy(false);
    if (error) {
      toast.error("تعذّر بدء الدوام", { description: error.message });
      return;
    }
    apply(asSession(data));
    toast.success("بدأ الدوام. يومك سعيد ☀️");
  }, [status, apply]);

  const end = useCallback(async () => {
    setBusy(true);
    const { data, error } = await createClient().rpc("end_work_session");
    setBusy(false);
    if (error) {
      toast.error("تعذّر إنهاء الدوام", { description: error.message });
      return;
    }
    apply(null);
    const reason = (data as WorkSession | null)?.ended_reason;
    if (reason === "auto_closed") toast.warning("الجلسة كانت منقفلة تلقائياً بسبب انقطاع الاتصال");
    else toast.success("انتهى الدوام. يعطيك العافية 🌙");
  }, [apply]);

  // ---- Heartbeat كل 60 ثانية (ويحدّث آخر ظهور حتى بدون جلسة) ----
  const beat = useCallback(async () => {
    const { data, error } = await createClient().rpc("heartbeat");
    if (error) return;
    const s = asSession(data);
    const had = sessionRef.current;
    if (had && !s) {
      toast.warning("انقفلت جلسة العمل تلقائياً", {
        description: "انقطع الاتصال أكثر من 15 دقيقة، فتم إغلاق الجلسة عند آخر نبضة.",
        duration: 15_000,
      });
    }
    if ((had?.id ?? null) !== (s?.id ?? null)) apply(s, false);
  }, [apply]);

  useEffect(() => {
    void beat();
    const iv = window.setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => document.visibilityState === "visible" && void beat();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", beat);
    return () => {
      window.clearInterval(iv);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", beat);
    };
  }, [beat]);

  // ---- فترات الخمول بتوقيتها الحقيقي (تشمل نوم الجهاز وتجميد التبويب) ----
  useEffect(
    () =>
      onIdleGap((gap) => {
        if (!sessionRef.current) return;
        void createClient().rpc("record_idle_gap", {
          p_since: gap.since.toISOString(),
          p_until: gap.until ? gap.until.toISOString() : null,
        });
      }),
    [onIdleGap],
  );

  // ---- تسجيل فترات الحالة داخل الجلسة (فقط عند التغيّر الفعلي) ----
  const lastSent = useRef<string | null>(null);
  useEffect(() => {
    if (!session) {
      lastSent.current = null;
      return;
    }
    const key = `${session.id}:${status}`;
    if (lastSent.current === key) return;
    // أول مرة للجلسة: start_work_session سجّل الحالة الابتدائية، لكن الإرسال آمن (الدالة تتجاهل نفس الحالة)
    lastSent.current = key;
    void createClient()
      .rpc("set_session_status", { p_status: status })
      .then(({ data, error }) => {
        if (error) {
          lastSent.current = null;
          return;
        }
        if (!asSession(data)) void beat();
      });
  }, [session, status, beat]);

  const value = useMemo(() => ({ session, busy, start, end }), [session, busy, start, end]);
  return <WorkSessionContext.Provider value={value}>{children}</WorkSessionContext.Provider>;
}
