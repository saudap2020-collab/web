"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Users, WifiOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/page-header";
import { UserAvatar } from "@/components/user-avatar";
import { StatusDot } from "@/components/status-dot";
import { usePresence } from "@/components/providers/presence-provider";
import { SystemIdleBanner } from "@/components/system-idle-banner";
import { STATUS_DISPLAY_ORDER, STATUS_META } from "@/lib/presence";
import { timeAgo } from "@/lib/time";
import type { PresenceStatus, TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Row extends TeamMember {
  status: PresenceStatus;
  message: string | null;
  since: string | null;
  isMe: boolean;
}

/** تطبيع للبحث العربي: توحيد الألف والياء والتاء المربوطة وإزالة التشكيل */
function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();
}

export function TeamBoard({ members, meId }: { members: TeamMember[]; meId: string }) {
  const { online, status: myStatus, message: myMessage, since: mySince, connection } = usePresence();
  const [filter, setFilter] = useState<PresenceStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [, tick] = useState(0);

  // تحديث نصوص "منذ…" كل 30 ثانية
  useEffect(() => {
    const iv = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(iv);
  }, []);

  const rows = useMemo<Row[]>(() => {
    return members.map((m) => {
      const isMe = m.id === meId;
      if (isMe) {
        return {
          ...m,
          isMe,
          status: connection === "offline" ? "offline" : myStatus,
          message: myMessage,
          since: mySince,
        };
      }
      const p = online.get(m.id);
      return p
        ? { ...m, isMe, status: p.status, message: p.message, since: p.since }
        : { ...m, isMe, status: "offline", message: null, since: m.last_seen_at };
    });
  }, [members, meId, online, myStatus, myMessage, mySince, connection]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(STATUS_DISPLAY_ORDER.map((s) => [s, 0])) as Record<PresenceStatus, number>;
    rows.forEach((r) => c[r.status]++);
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const q = normalize(query);
    return rows
      .filter((r) => filter === "all" || r.status === filter)
      .filter((r) => !q || normalize(r.full_name).includes(q))
      .sort((a, b) => {
        const d = STATUS_DISPLAY_ORDER.indexOf(a.status) - STATUS_DISPLAY_ORDER.indexOf(b.status);
        return d !== 0 ? d : a.full_name.localeCompare(b.full_name, "ar");
      });
  }, [rows, filter, query]);

  const onlineCount = rows.length - counts.offline;

  return (
    <>
      <PageHeader
        title="لوحة الفريق"
        description={
          <>
            <span className="ltr-nums">{onlineCount}</span> متصل من أصل <span className="ltr-nums">{rows.length}</span>
          </>
        }
      >
        {connection !== "connected" && (
          <Badge variant="outline" className="gap-1.5 text-amber-700">
            <WifiOff />
            {connection === "offline" ? "غير متصل بالإنترنت" : "جاري الاتصال…"}
          </Badge>
        )}
      </PageHeader>

      <SystemIdleBanner />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-72">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث بالاسم…"
            className="ps-9"
            data-testid="team-search"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="فلتر الحالة">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")} count={rows.length} testId="filter-all">
            الكل
          </FilterChip>
          {STATUS_DISPLAY_ORDER.map((s) => (
            <FilterChip
              key={s}
              active={filter === s}
              onClick={() => setFilter(s)}
              count={counts[s]}
              testId={`filter-${s}`}
            >
              <StatusDot status={s} className="size-2.5" />
              {STATUS_META[s].label}
            </FilterChip>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed py-16 text-muted-foreground">
          <Users className="size-8" />
          ما فيه أحد يطابق البحث
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid="team-grid">
          {visible.map((r) => (
            <MemberCard key={r.id} row={r} />
          ))}
        </ul>
      )}
    </>
  );
}

function FilterChip({
  active,
  onClick,
  count,
  children,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  count: number;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent",
      )}
    >
      {children}
      <span className={cn("ltr-nums text-xs", active ? "opacity-80" : "text-muted-foreground")}>{count}</span>
    </button>
  );
}

function MemberCard({ row }: { row: Row }) {
  const meta = STATUS_META[row.status];
  const offline = row.status === "offline";
  return (
    <li
      data-testid="member-card"
      data-user-id={row.id}
      data-status={row.status}
      className={cn(
        "flex gap-3 rounded-xl border bg-card p-4 shadow-xs transition-shadow hover:shadow-sm",
        offline && "opacity-75",
      )}
    >
      <UserAvatar id={row.id} name={row.full_name} url={row.avatar_url} status={row.status} size="lg" />
      <div className="grid min-w-0 flex-1 content-start gap-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-semibold" data-testid="member-name">
            {row.full_name}
          </span>
          {row.isMe && (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              أنت
            </Badge>
          )}
        </div>
        <span className={cn("text-sm font-medium", meta.text)} data-testid="member-status">
          {meta.label}
        </span>
        {row.message && (
          <p className="line-clamp-2 text-sm text-muted-foreground" data-testid="member-message">
            «{row.message}»
          </p>
        )}
        <span className="text-xs text-muted-foreground">
          {offline
            ? row.since
              ? `آخر ظهور ${timeAgo(row.since)}`
              : "ما ظهر بعد"
            : row.since
              ? timeAgo(row.since) === "الآن" ? "الآن" : `على هالحالة ${timeAgo(row.since)}`
              : null}
        </span>
      </div>
    </li>
  );
}
