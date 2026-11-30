import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * بديل pg_cron: Vercel Cron يستدعي هذا المسار كل 5 دقائق (انظر vercel.json).
 * Vercel يرسل تلقائياً: Authorization: Bearer <CRON_SECRET>
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data, error } = await createAdminClient().rpc("close_stale_sessions");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ closed: data ?? 0, at: new Date().toISOString() });
}
