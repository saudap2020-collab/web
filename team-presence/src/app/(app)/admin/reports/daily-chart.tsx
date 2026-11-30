"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const DAY_FMT = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDay = (d: string) => DAY_FMT.format(new Date(d + "T00:00:00Z"));
const fmtHours = (h: number) => {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return mm ? `${hh}س ${mm}د` : `${hh}س`;
};

export function DailyChart({ data }: { data: { day: string; net: number; idle: number }[] }) {
  return (
    <div className="h-72 w-full" dir="ltr" data-testid="daily-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={data.length > 20 ? 2 : 8}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="day"
            tickFormatter={fmtDay}
            tickLine={false}
            axisLine={false}
            reversed
            fontSize={12}
            stroke="var(--muted-foreground)"
            minTickGap={12}
          />
          <YAxis
            orientation="right"
            tickLine={false}
            axisLine={false}
            fontSize={12}
            width={36}
            stroke="var(--muted-foreground)"
            tickFormatter={(v) => `${v}س`}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: "var(--accent)", opacity: 0.5 }}
            labelFormatter={(l) => fmtDay(String(l))}
            formatter={(v, name) => [fmtHours(Number(v)), name]}
            contentStyle={{
              direction: "rtl",
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--popover)",
              color: "var(--popover-foreground)",
              fontFamily: "var(--font-arabic)",
            }}
          />
          <Legend wrapperStyle={{ direction: "rtl", fontFamily: "var(--font-arabic)", fontSize: 13 }} />
          <Bar dataKey="net" name="صافي الساعات" stackId="h" fill="var(--chart-1)" radius={[0, 0, 0, 0]} />
          <Bar dataKey="idle" name="بعيد" stackId="h" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
