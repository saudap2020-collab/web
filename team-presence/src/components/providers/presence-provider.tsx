"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { IDLE_TIMEOUT_MS } from "@/lib/env";
import { computeStatus, pickMeta, sanitizeMessage, type ManualStatus, type PresenceMeta } from "@/lib/presence";
import type { PresenceStatus } from "@/lib/types";

type Connection = "connecting" | "connected" | "offline";

interface PresenceContextValue {
  /** حالتي المحسوبة */
  status: PresenceStatus;
  manual: ManualStatus | null;
  message: string | null;
  since: string;
  idle: boolean;
  connection: Connection;
  setManual: (manual: ManualStatus | null, message?: string | null) => void;
  setMessage: (message: string | null) => void;
  /** الحضور اللحظي لكل الفريق: userId → meta */
  online: Map<string, PresenceMeta>;
  /**
   * اشتراك في "فترات الخمول" بتوقيتها الحقيقي (حتى لو كان الجهاز نايم أو التبويب مجمّد).
   * until = null يعني الموظف ما زال خاملاً.
   */
  onIdleGap: (cb: (gap: IdleGap) => void) => () => void;
  /** حالة صلاحية كشف الحركة على مستوى الجهاز */
  systemIdle: SystemIdleState;
  /** يطلب الإذن (لازم من ضغطة زر) ويشغّل الكشف على مستوى الجهاز */
  enableSystemIdle: () => Promise<SystemIdleState>;
}

// أنواع مبسطة لـ IdleDetector (غير موجودة في lib.dom بعد)
interface IdleDetectorLike extends EventTarget {
  userState: "active" | "idle" | null;
  screenState: "locked" | "unlocked" | null;
  start(opts: { threshold: number; signal?: AbortSignal }): Promise<void>;
}
interface IdleDetectorCtor {
  new (): IdleDetectorLike;
  requestPermission(): Promise<"granted" | "denied">;
}
const getIdleDetector = (): IdleDetectorCtor | null =>
  typeof window !== "undefined" && "IdleDetector" in window
    ? ((window as unknown as { IdleDetector: IdleDetectorCtor }).IdleDetector)
    : null;

/** كشف الخمول على مستوى الجهاز (Idle Detection API — Chrome/Edge) */
export type SystemIdleState = "unsupported" | "prompt" | "granted" | "denied";

export interface IdleGap {
  since: Date;
  until: Date | null;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function usePresence() {
  const ctx = useContext(PresenceContext);
  if (!ctx) throw new Error("usePresence must be used inside <PresenceProvider>");
  return ctx;
}

const CHANNEL = "office";
const PRESENCE_MAX_CALLS = 4;
const PRESENCE_WINDOW_MS = 31_000;
const ACTIVITY_KEY = "hadir:last-activity";
const manualKey = (uid: string) => `hadir:manual:${uid}`;

/**
 * أحداث "فيه حركة" فقط — لا نقرأ أي تفاصيل من الحدث
 * (لا مكان الماوس، ولا أي مفتاح انضغط).
 */
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "pointerdown", "wheel"] as const;
// ملاحظة: لا نستخدم "scroll" لأن تغيّر التخطيط قد يطلقه بدون أي تفاعل من المستخدم.

function readManual(uid: string): { manual: ManualStatus | null; message: string | null } {
  try {
    const raw = localStorage.getItem(manualKey(uid));
    if (!raw) return { manual: null, message: null };
    const v = JSON.parse(raw);
    const manual = ["dnd", "in_meeting", "brb"].includes(v.manual) ? (v.manual as ManualStatus) : null;
    return { manual, message: sanitizeMessage(v.message) };
  } catch {
    return { manual: null, message: null };
  }
}

export function PresenceProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const [manual, setManualState] = useState<ManualStatus | null>(null);
  const [message, setMessageState] = useState<string | null>(null);
  const [idle, setIdle] = useState(false);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [online, setOnline] = useState<Map<string, PresenceMeta>>(new Map());

  const status = computeStatus({ manual, idle });

  // "من متى" — يتغير فقط إذا تغيرت الحالة نفسها
  const [since, setSince] = useState(() => new Date().toISOString());
  const prevStatus = useRef(status);
  useEffect(() => {
    if (prevStatus.current !== status) {
      prevStatus.current = status;
      setSince(new Date().toISOString());
    }
  }, [status]);

  // ---- الحالة اليدوية (تُحفظ في المتصفح وتتزامن بين التبويبات) ----
  useEffect(() => {
    const v = readManual(userId);
    setManualState(v.manual);
    setMessageState(v.message);
    const onStorage = (e: StorageEvent) => {
      if (e.key === manualKey(userId)) {
        const n = readManual(userId);
        setManualState(n.manual);
        setMessageState(n.message);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [userId]);

  const persist = useCallback(
    (m: ManualStatus | null, msg: string | null) => {
      try {
        localStorage.setItem(manualKey(userId), JSON.stringify({ manual: m, message: msg }));
      } catch {
        /* التخزين غير متاح — نكتفي بالحالة في الذاكرة */
      }
    },
    [userId],
  );

  const setManual = useCallback(
    (m: ManualStatus | null, msg?: string | null) => {
      const nextMsg = msg === undefined ? message : sanitizeMessage(msg);
      setManualState(m);
      setMessageState(nextMsg);
      persist(m, nextMsg);
    },
    [message, persist],
  );

  const setMessage = useCallback(
    (msg: string | null) => {
      const clean = sanitizeMessage(msg);
      setMessageState(clean);
      persist(manual, clean);
    },
    [manual, persist],
  );

  // ---- كشف الخمول ----
  const idleRef = useRef(false);
  idleRef.current = idle;
  const manualRef = useRef(manual);
  manualRef.current = manual;
  const gapListeners = useRef(new Set<(gap: IdleGap) => void>());
  /** true = كاشف الجهاز شغّال، فهو اللي يقرر الخمول (مو أحداث الصفحة) */
  const systemOnRef = useRef(false);
  // الحالة اليدوية (في اجتماع / لا تزعج / برجع بعد شوي) تغلب الخمول، فما نسجّل فجوة
  const emitGap = useCallback((gap: IdleGap) => {
    if (manualRef.current !== null) return;
    gapListeners.current.forEach((cb) => cb(gap));
  }, []);
  const onIdleGap = useCallback((cb: (gap: IdleGap) => void) => {
    gapListeners.current.add(cb);
    return () => {
      gapListeners.current.delete(cb);
    };
  }, []);
  useEffect(() => {
    let lastLocal = Date.now();
    let lastShared = 0;

    const readShared = () => {
      try {
        return Number(localStorage.getItem(ACTIVITY_KEY)) || 0;
      } catch {
        return 0;
      }
    };

    const onActivity = (e: Event) => {
      // المتصفح يطلق mousemove "وهمي" (بدون حركة) لما تتغير الصفحة تحت مؤشر ثابت،
      // مثلاً لحظة تحوّل الحالة إلى "بعيد". نتجاهله حتى لا ترجع الحالة "متاح" بدون حركة حقيقية.
      // (نقرأ فقط هل فيه إزاحة أو لا، ولا نحفظ أي إحداثيات)
      if (e.type === "mousemove") {
        const m = e as MouseEvent;
        if (m.movementX === 0 && m.movementY === 0) return;
      }
      const now = Date.now();

      // رجوع بعد غياب ما لاحظه المؤقت (الجهاز نام، الشاشة انقفلت، أو المتصفح جمّد التبويب):
      // نسجّل فترة "بعيد" بأثر رجعي من لحظة بداية الخمول الفعلية
      // (إذا كاشف الجهاز شغّال، غياب الأحداث عن الصفحة ما يعني خمول: ممكن يشتغل في برنامج ثاني)
      if (!systemOnRef.current && !idleRef.current && now - lastLocal >= IDLE_TIMEOUT_MS) {
        const latest = Math.max(lastLocal, readShared());
        if (now - latest >= IDLE_TIMEOUT_MS) {
          emitGap({ since: new Date(latest + IDLE_TIMEOUT_MS), until: new Date(now) });
        }
      }

      lastLocal = now;
      if (idleRef.current) setIdle(false); // يرجع "متاح" فوراً
      // مشاركة "آخر نشاط" مع باقي التبويبات بحد أقصى مرة كل 15 ثانية
      if (now - lastShared > 15_000) {
        lastShared = now;
        try {
          localStorage.setItem(ACTIVITY_KEY, String(now));
        } catch {}
      }
    };

    const check = () => {
      if (systemOnRef.current) return; // كاشف الجهاز يتولى القرار
      const latest = Math.max(lastLocal, readShared());
      const isIdle = Date.now() - latest >= IDLE_TIMEOUT_MS;
      if (isIdle && !idleRef.current) {
        // بداية الخمول الحقيقية = آخر نشاط + المهلة (حتى لو تأخر المؤقت بسبب إبطاء المتصفح)
        emitGap({ since: new Date(latest + IDLE_TIMEOUT_MS), until: null });
      }
      if (isIdle !== idleRef.current) setIdle(isIdle);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === ACTIVITY_KEY) check();
    };

    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true, capture: true }));
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("resume", check);
    window.addEventListener("pageshow", check);
    const iv = window.setInterval(check, Math.min(5_000, IDLE_TIMEOUT_MS / 4));
    return () => {
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, onActivity, { capture: true }));
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("resume", check);
      window.removeEventListener("pageshow", check);
      window.clearInterval(iv);
    };
  }, [emitGap]);

  // ---- كشف الخمول على مستوى الجهاز (أي حركة ماوس أو كيبورد في أي برنامج) ----
  // المتصفح يعطينا بس: نشط/خامل، والشاشة مقفلة/مفتوحة. بدون أي تفاصيل ثانية.
  const [systemIdle, setSystemIdle] = useState<SystemIdleState>("unsupported");
  const detectorAbort = useRef<AbortController | null>(null);

  const startSystemDetector = useCallback(async () => {
    const Ctor = getIdleDetector();
    if (!Ctor || detectorAbort.current) return;
    const controller = new AbortController();
    try {
      const detector = new Ctor();
      const apply = () => {
        const isIdle = detector.userState === "idle" || detector.screenState === "locked";
        if (isIdle && !idleRef.current) {
          // الخمول يبدأ الحين (المتصفح ينبّهنا بعد مرور المهلة) أو لحظة قفل الشاشة
          emitGap({ since: new Date(), until: null });
        }
        if (isIdle !== idleRef.current) setIdle(isIdle);
      };
      detector.addEventListener("change", apply);
      // أقل مهلة يسمح بها المتصفح دقيقة
      await detector.start({ threshold: Math.max(60_000, IDLE_TIMEOUT_MS), signal: controller.signal });
      detectorAbort.current = controller;
      systemOnRef.current = true;
      apply();
    } catch {
      systemOnRef.current = false;
      detectorAbort.current = null;
    }
  }, [emitGap]);

  useEffect(() => {
    if (!getIdleDetector()) return;
    let cancelled = false;
    (async () => {
      let state: SystemIdleState = "prompt";
      try {
        const p = await navigator.permissions.query({ name: "idle-detection" as PermissionName });
        state = p.state as SystemIdleState;
      } catch {
        /* بعض المتصفحات ما تدعم الاستعلام */
      }
      if (cancelled) return;
      setSystemIdle(state);
      if (state === "granted") void startSystemDetector();
    })();
    return () => {
      cancelled = true;
      detectorAbort.current?.abort();
      detectorAbort.current = null;
      systemOnRef.current = false;
    };
  }, [startSystemDetector]);

  const enableSystemIdle = useCallback(async (): Promise<SystemIdleState> => {
    const Ctor = getIdleDetector();
    if (!Ctor) return "unsupported";
    let result: SystemIdleState = "denied";
    try {
      result = await Ctor.requestPermission();
    } catch {
      result = "denied";
    }
    setSystemIdle(result);
    if (result === "granted") await startSystemDetector();
    return result;
  }, [startSystemDetector]);

  // ---- قناة الحضور ----
  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const meta = useMemo<PresenceMeta>(
    () => ({ user_id: userId, status, message, since }),
    [userId, status, message, since],
  );
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const lastTracked = useRef<string>("");

  // Supabase Realtime يسمح بـ 5 استدعاءات presence لكل 30 ثانية لكل عميل،
  // وتجاوزها يفصل العميل من القناة. نلتزم بـ 4 ونؤجّل الباقي ونرسل آخر حالة فقط.
  const sentAt = useRef<number[]>([]);
  const deferred = useRef<number | null>(null);

  const track = useCallback(async (force = false): Promise<void> => {
    const ch = channelRef.current;
    if (!ch || !subscribedRef.current) return;
    const payload = metaRef.current;
    const sig = JSON.stringify(payload);
    // نرسل فقط إذا تغيّر شيء فعلاً
    if (!force && sig === lastTracked.current) return;

    const now = Date.now();
    sentAt.current = sentAt.current.filter((t) => now - t < PRESENCE_WINDOW_MS);
    if (sentAt.current.length >= PRESENCE_MAX_CALLS) {
      if (deferred.current === null) {
        const wait = PRESENCE_WINDOW_MS - (now - sentAt.current[0]) + 100;
        deferred.current = window.setTimeout(() => {
          deferred.current = null;
          void track(force);
        }, wait);
      }
      return;
    }
    sentAt.current.push(now);
    lastTracked.current = sig;
    await ch.track(payload);
  }, []);

  useEffect(
    () => () => {
      if (deferred.current !== null) window.clearTimeout(deferred.current);
    },
    [],
  );

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let channel: RealtimeChannel | null = null;

    (async () => {
      // قناة خاصة: Supabase يتحقق من RLS على realtime.messages (مستخدم نشط فقط)
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase.channel(CHANNEL, { config: { private: true, presence: { key: userId } } });
      channelRef.current = channel;

      channel.on("presence", { event: "sync" }, () => {
        const state = channel!.presenceState<PresenceMeta>();
        const map = new Map<string, PresenceMeta>();
        for (const [key, metas] of Object.entries(state)) {
          const best = pickMeta(metas);
          if (best) map.set(key, { user_id: key, status: best.status, message: best.message ?? null, since: best.since });
        }
        setOnline(map);
      });

      channel.subscribe((s) => {
        if (s === "SUBSCRIBED") {
          subscribedRef.current = true;
          setConnection("connected");
          void track(true); // أول اشتراك أو إعادة اتصال
        } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
          subscribedRef.current = false;
          setConnection(navigator.onLine ? "connecting" : "offline");
        }
      });
    })();

    const onOffline = () => setConnection("offline");
    const onOnline = () => setConnection(subscribedRef.current ? "connected" : "connecting");
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      subscribedRef.current = false;
      channelRef.current = null;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId, track]);

  // إرسال التحديث عند تغيّر الحالة أو الرسالة فقط
  useEffect(() => {
    void track();
  }, [meta, track]);

  const value = useMemo<PresenceContextValue>(
    () => ({
      status,
      manual,
      message,
      since,
      idle,
      connection,
      setManual,
      setMessage,
      online,
      onIdleGap,
      systemIdle,
      enableSystemIdle,
    }),
    [status, manual, message, since, idle, connection, setManual, setMessage, online, onIdleGap, systemIdle, enableSystemIdle],
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
