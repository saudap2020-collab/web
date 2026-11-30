import { describe, expect, it } from "vitest";
import { computeStatus, pickMeta, sanitizeMessage } from "@/lib/presence";
import { dayKey, fromZonedInputValue, toZonedInputValue, weekStartKey, zonedDayStart } from "@/lib/time";

describe("computeStatus — ترتيب الأولوية", () => {
  it("لا تزعج يغلب كل شيء", () => {
    expect(computeStatus({ manual: "dnd", idle: true })).toBe("dnd");
  });
  it("في اجتماع يغلب الخمول", () => {
    expect(computeStatus({ manual: "in_meeting", idle: true })).toBe("in_meeting");
  });
  it("الخمول = بعيد", () => {
    expect(computeStatus({ manual: null, idle: true })).toBe("away");
  });
  it("برجع بعد شوي", () => {
    expect(computeStatus({ manual: "brb", idle: false })).toBe("brb");
  });
  it("بدون شيء = متاح", () => {
    expect(computeStatus({ manual: null, idle: false })).toBe("available");
  });
});

describe("pickMeta", () => {
  it("أي تبويب نشط يجعل الموظف متاحاً", () => {
    const m = pickMeta([
      { user_id: "a", status: "away", message: null, since: "2026-01-01T00:00:00Z" },
      { user_id: "a", status: "available", message: null, since: "2026-01-01T00:01:00Z" },
    ]);
    expect(m?.status).toBe("available");
  });
});

describe("sanitizeMessage", () => {
  it("يقص ويحذف الفراغات", () => {
    expect(sanitizeMessage("   ")).toBeNull();
    expect(sanitizeMessage(" a   b ")).toBe("a b");
    expect(sanitizeMessage("x".repeat(200))!.length).toBe(80);
  });
});

describe("time helpers", () => {
  it("بداية اليوم بتوقيت الرياض = 21:00Z لليوم السابق", () => {
    expect(zonedDayStart("2026-11-30", "Asia/Riyadh").toISOString()).toBe("2026-11-29T21:00:00.000Z");
  });
  it("dayKey بتوقيت الرياض", () => {
    expect(dayKey("2026-11-29T21:30:00Z", "Asia/Riyadh")).toBe("2026-11-30");
  });
  it("الأسبوع يبدأ الأحد", () => {
    expect(weekStartKey("2026-12-02")).toBe("2026-11-29"); // الأربعاء → الأحد
  });
  it("تحويل حقل الوقت ذهاباً وإياباً", () => {
    const d = new Date("2026-11-30T05:15:00Z");
    const v = toZonedInputValue(d, "Asia/Riyadh");
    expect(v).toBe("2026-11-30T08:15");
    expect(fromZonedInputValue(v, "Asia/Riyadh")!.toISOString()).toBe(d.toISOString());
  });
});
