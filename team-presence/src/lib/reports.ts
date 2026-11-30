import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StatusPeriod, WorkSession } from "@/lib/types";

/**
 * يجلب الجلسات المتقاطعة مع المدى [from, to) مع فترات حالاتها.
 * RLS يحدد تلقائياً: الموظف يشوف جلساته فقط، والأدمن يشوف الكل.
 */
export async function fetchSessionsInRange(
  supabase: SupabaseClient,
  opts: { from: Date; to: Date; userId?: string | null },
): Promise<{ sessions: WorkSession[]; periods: StatusPeriod[] }> {
  let q = supabase
    .from("work_sessions")
    .select("*")
    .lt("started_at", opts.to.toISOString())
    .or(`ended_at.is.null,ended_at.gt.${opts.from.toISOString()}`)
    .order("started_at", { ascending: false })
    .limit(5000);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  const { data: sessions, error } = await q;
  if (error) throw new Error(error.message);

  const ids = (sessions ?? []).map((s) => s.id as string);
  const periods: StatusPeriod[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error: e } = await supabase
      .from("status_periods")
      .select("*")
      .in("session_id", ids.slice(i, i + 100));
    if (e) throw new Error(e.message);
    periods.push(...((data as StatusPeriod[]) ?? []));
  }
  return { sessions: (sessions as WorkSession[]) ?? [], periods };
}
