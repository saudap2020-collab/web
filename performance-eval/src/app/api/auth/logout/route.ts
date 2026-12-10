import { NextResponse, type NextRequest } from "next/server";
import { withSession } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/session";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) await withSession(token, (db) => db.query("select pe.logout()")).catch(() => {});
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
