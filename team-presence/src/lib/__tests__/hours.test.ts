import { describe, expect, it } from "vitest";
import { sessionTotals, sumDays, totalsByUserAndDay, type PeriodLike, type SessionLike } from "@/lib/hours";

const S = (id: string, start: string, end: string | null, user = "u1"): SessionLike => ({
  id,
  user_id: user,
  started_at: start,
  ended_at: end,
});
const P = (sid: string, status: PeriodLike["status"], start: string, end: string | null): PeriodLike => ({
  session_id: sid,
  status,
  started_at: start,
  ended_at: end,
});

describe("sessionTotals", () => {
  it("يطرح فترات بعيد من وقت الجلسة", () => {
    const s = S("s1", "2026-11-30T06:00:00Z", "2026-11-30T14:00:00Z"); // 8 ساعات
    const periods = [
      P("s1", "available", "2026-11-30T06:00:00Z", "2026-11-30T09:00:00Z"),
      P("s1", "away", "2026-11-30T09:00:00Z", "2026-11-30T10:00:00Z"),
      P("s1", "in_meeting", "2026-11-30T10:00:00Z", "2026-11-30T11:00:00Z"),
      P("s1", "brb", "2026-11-30T11:00:00Z", "2026-11-30T11:30:00Z"),
      P("s1", "available", "2026-11-30T11:30:00Z", "2026-11-30T14:00:00Z"),
    ];
    const t = sessionTotals(s, periods);
    expect(t.grossSec).toBe(8 * 3600);
    expect(t.idleSec).toBe(1.5 * 3600);
    expect(t.netSec).toBe(6.5 * 3600);
  });

  it("الجلسة المفتوحة تُحسب حتى الآن، وفترة بعيد المفتوحة كذلك", () => {
    const now = Date.parse("2026-11-30T08:00:00Z");
    const s = S("s1", "2026-11-30T06:00:00Z", null);
    const t = sessionTotals(s, [P("s1", "away", "2026-11-30T07:30:00Z", null)], now);
    expect(t.grossSec).toBe(2 * 3600);
    expect(t.idleSec).toBe(30 * 60);
  });

  it("يقص الفترات الخارجة عن حدود الجلسة ويدمج المتداخلة", () => {
    const s = S("s1", "2026-11-30T06:00:00Z", "2026-11-30T07:00:00Z");
    const t = sessionTotals(s, [
      P("s1", "away", "2026-11-30T05:00:00Z", "2026-11-30T06:30:00Z"),
      P("s1", "away", "2026-11-30T06:15:00Z", "2026-11-30T06:45:00Z"),
      P("s2", "away", "2026-11-30T06:00:00Z", "2026-11-30T07:00:00Z"), // جلسة أخرى
    ]);
    expect(t.idleSec).toBe(45 * 60);
    expect(t.netSec).toBe(15 * 60);
  });
});

describe("totalsByUserAndDay (Asia/Riyadh)", () => {
  it("يقسم الجلسة اللي تعدّي منتصف الليل بتوقيت الرياض", () => {
    // 22:00 → 02:00 بتوقيت الرياض = 19:00Z → 23:00Z
    const s = S("s1", "2026-11-29T19:00:00Z", "2026-11-29T23:00:00Z");
    const m = totalsByUserAndDay([s], [P("s1", "away", "2026-11-29T20:30:00Z", "2026-11-29T21:30:00Z")], {
      tz: "Asia/Riyadh",
    });
    const days = m.get("u1")!;
    expect([...days.keys()].sort()).toEqual(["2026-11-29", "2026-11-30"]);
    expect(days.get("2026-11-29")!.grossSec).toBe(2 * 3600);
    expect(days.get("2026-11-29")!.idleSec).toBe(30 * 60);
    expect(days.get("2026-11-30")!.grossSec).toBe(2 * 3600);
    expect(days.get("2026-11-30")!.idleSec).toBe(30 * 60);
    expect(sumDays(days, "2026-11-29", "2026-11-30").netSec).toBe(3 * 3600);
  });

  it("يحترم حدود المدى المطلوب", () => {
    const s = S("s1", "2026-11-29T19:00:00Z", "2026-11-29T23:00:00Z");
    const m = totalsByUserAndDay([s], [], { tz: "Asia/Riyadh", fromKey: "2026-11-30", toKey: "2026-11-30" });
    expect(sumDays(m.get("u1"), "2026-01-01", "2026-12-31").grossSec).toBe(2 * 3600);
  });
});
